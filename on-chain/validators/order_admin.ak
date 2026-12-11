//// `order_admin`: the admin of an order's smart wallet.
////
//// ContractsLibrary's smart wallet lets its admin open the wallet, rewrite its
//// rules and close it, and on close the admin may send the funds anywhere.
//// Making the admin this script, instead of a person's key, closes that
//// escape hatch: it only ever authorises
////   - Open:   the wallet token is minted, with this order's rules, signed by
////             the buyer and the co-op board;
////   - Settle: the wallet token is burned and every party is paid at least
////             what the settlement formula says;
////   - Refund: the wallet token is burned before any collection and the buyer
////             gets everything back.
//// Anything that neither mints nor burns the wallet token, such as an attempt
//// to rewrite the wallet's rules, is refused.
////
//// It runs as a "withdraw-0" script (the library's convention for script
//// admins). It does not take the wallet's hash as a parameter, because the
//// wallet's hash depends on this script's hash; it finds the wallet through
//// the token being minted or burned instead.

use aiken/collection/list
use aiken/interval.{Finite}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{InlineDatum, Transaction}
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/types.{WalletDatum} as wallet_types
use contracts_library/withdraw_zero
use farmgate/order.{amount_of, paid_at_least, signed_by}
use farmgate/settlement.{Settlement, settle}
use farmgate/types.{
  AdminAction, Open, OrderState, OrderTerms, Refund, Settle, initial_state,
  terms_hash, terms_valid,
}

validator order_admin(terms: OrderTerms) {
  /// Registering this script's stake credential is always allowed; nothing
  /// else (it is never deregistered, so it can never be switched off).
  publish(_redeemer: Data, certificate: Certificate, _self: Transaction) {
    withdraw_zero.accept_registration(certificate)
  }

  withdraw(action: AdminAction, _account: Credential, self: Transaction) {
    when action is {
      Open -> validate_open(terms, self)
      Settle { accepted_units } -> validate_settle(terms, accepted_units, self)
      Refund -> validate_refund(terms, self)
    }
  }

  else(_) {
    fail
  }
}

// ---------------------------------------------------------------------- Open

/// The order's terms are sound, the buyer and the board signed, it opens
/// before its deadline, and the new wallet carries exactly this order's
/// rules: the `order_rules` state at its starting point plus one stateless
/// spender (the recipient allow-list) and one stateless depositor (the
/// deposit allow-list).
fn validate_open(terms: OrderTerms, self: Transaction) -> Bool {
  let (wallet_policy, wallet_token) = wallet_token_moved(self, 1)
  expect Finite(upper) = self.validity_range.upper_bound.bound_type
  expect Some(wallet_output) = list.find(
    self.outputs,
    fn(output) {
      output.address.payment_credential == Script(wallet_policy) && assets.quantity_of(
        output.value,
        wallet_policy,
        wallet_token,
      ) == 1
    },
  )
  expect InlineDatum(raw) = wallet_output.datum
  expect datum: WalletDatum = raw
  let initial: Data = initial_state(terms)
  let stateless: Data = 0
  expect [Pair(_, first), Pair(_, second)] = datum.spenders
  expect [Pair(_, deposit_rule)] = datum.depositors
  and {
    terms_valid(terms),
    upper < terms.deadline,
    signed_by(self, terms.buyer),
    board_signed(terms, self),
    or {
      first == initial && second == stateless,
      first == stateless && second == initial,
    },
    deposit_rule == stateless,
  }
}

// -------------------------------------------------------------------- Settle

/// The accepted quantity is agreed by the buyer and the board, or decided by
/// the arbiter with either of them; it is at most what was collected; and every
/// party receives at least its share under the settlement formula.
fn validate_settle(
  terms: OrderTerms,
  accepted_units: Int,
  self: Transaction,
) -> Bool {
  let (wallet_policy, wallet_token) = wallet_token_moved(self, -1)
  let state = order_state(terms, self, wallet_policy)
  let wallet_amount = wallet_input_amount(
    terms,
    self,
    wallet_policy,
    wallet_token,
  )
  let buyer = signed_by(self, terms.buyer)
  let arbiter = signed_by(self, terms.arbiter)
  let authorised = or {
    buyer && board_signed(terms, self),
    arbiter && ( buyer || board_signed(terms, self) ),
  }
  let Settlement { farmer_payouts, fee, coop, buyer: buyer_share } = settle(
    terms,
    state,
    accepted_units,
    wallet_amount,
  )
  and {
    accepted_units >= 0,
    accepted_units <= state.total_collected,
    authorised,
    farmers_paid(self, terms, farmer_payouts),
    paid_at_least(self, terms.fee_address, terms.currency, fee),
    paid_at_least(self, terms.coop_address, terms.currency, coop),
    paid_at_least(self, terms.buyer_address, terms.currency, buyer_share),
  }
}

fn farmers_paid(
  self: Transaction,
  terms: OrderTerms,
  payouts: List<Int>,
) -> Bool {
  expect list.length(payouts) == list.length(terms.farmers)
  list.indexed_foldr(
    terms.farmers,
    True,
    fn(i, farmer, ok) {
      expect Some(amount) = list.at(payouts, i)
      ok && paid_at_least(self, farmer.address, terms.currency, amount)
    },
  )
}

// -------------------------------------------------------------------- Refund

/// Only before any produce was collected: either the deadline has passed (no
/// signatures needed, so a buyer is never stuck), or the buyer and the board
/// cancel together. The buyer receives everything in the escrow.
fn validate_refund(terms: OrderTerms, self: Transaction) -> Bool {
  let (wallet_policy, wallet_token) = wallet_token_moved(self, -1)
  let state = order_state(terms, self, wallet_policy)
  let wallet_amount = wallet_input_amount(
    terms,
    self,
    wallet_policy,
    wallet_token,
  )
  let past_deadline = when self.validity_range.lower_bound.bound_type is {
    Finite(lower) -> lower > terms.deadline
    _ -> False
  }
  and {
    state.total_collected == 0,
    or {
      past_deadline,
      signed_by(self, terms.buyer) && board_signed(terms, self),
    },
    paid_at_least(self, terms.buyer_address, terms.currency, wallet_amount),
  }
}

// ------------------------------------------------------------------- helpers

/// The wallet token minted (`quantity` 1) or burned (`quantity` -1) in this
/// transaction. Fails if there is not exactly one such token: that is what
/// stops this admin from authorising anything but Open, Settle and Refund.
fn wallet_token_moved(self: Transaction, quantity: Int) -> (PolicyId, AssetName) {
  expect [(policy, name, moved)] = assets.flatten(self.mint)
  expect moved == quantity
  (policy, name)
}

/// This order's state, read from the wallet being closed: the one `spenders`
/// entry that is an `OrderState` carrying this order's fingerprint.
fn order_state(
  terms: OrderTerms,
  self: Transaction,
  wallet_policy: PolicyId,
) -> OrderState {
  expect Some(wallet_input) = list.find(
    self.inputs,
    fn(input) {
      input.output.address.payment_credential == Script(wallet_policy)
    },
  )
  expect InlineDatum(raw) = wallet_input.output.datum
  expect datum: WalletDatum = raw
  let fingerprint = terms_hash(terms)
  expect [state] = list.filter_map(
    datum.spenders,
    fn(entry) {
      let Pair(_, data) = entry
      if data is OrderState {
        if data.terms_hash == fingerprint {
          Some(data)
        } else {
          None
        }
      } else {
        None
      }
    },
  )
  state
}

/// How much of the order's currency the wallet being closed holds.
fn wallet_input_amount(
  terms: OrderTerms,
  self: Transaction,
  wallet_policy: PolicyId,
  wallet_token: AssetName,
) -> Int {
  amount_of(
    checks.sum_at_credential(
      list.map(self.inputs, fn(input) { input.output }),
      Script(wallet_policy),
      wallet_token,
    ),
    terms.currency,
  )
}

/// Whether the co-op board (M-of-N from the co-op's settings UTxO) signed.
/// False, rather than a failure, when the settings UTxO is not referenced, so
/// paths that don't need the board (arbiter + buyer, deadline refund) work
/// without it.
fn board_signed(terms: OrderTerms, self: Transaction) -> Bool {
  let settings_present = list.any(
    self.reference_inputs,
    fn(input) {
      assets.quantity_of(
        input.output.value,
        terms.settings_policy,
        terms.settings_token_name,
      ) == 1
    },
  )
  settings_present && checks.signed_m_of_n(
    self,
    terms.settings_policy,
    terms.settings_token_name,
  )
}
