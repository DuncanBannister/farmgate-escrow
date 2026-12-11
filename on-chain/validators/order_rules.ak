//// `order_rules`: the rule script that guards every collection.
////
//// It is a delegated "withdraw-0" script of the order's smart wallet (from
//// ContractsLibrary): the wallet runs it on every `Spend`, alongside the
//// board's M-of-N signature check. Its own state, the order's tallies, lives
//// in the wallet datum's `spenders` map under this script's hash. It follows
//// the library's reference pattern for stateful scripts (`spending_window`).
////
//// A collection is worked out from how the state changes, so it needs no
//// redeemer: exactly one farmer's tally grows by the units delivered and by
//// the advance owed for them, and that advance leaves the wallet for that
//// farmer's address.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/withdrawal
use farmgate/order.{amount_of, min_wallet_lovelace, paid_at_least, signed_by}
use farmgate/settlement.{advance_for}
use farmgate/types.{Farmer, OrderState, OrderTerms, Tally, ada, initial_state}

validator order_rules(
  wallet: Credential,
  wallet_token_name: AssetName,
  terms: OrderTerms,
) {
  /// Registration: the wallet must start with this order's initial state.
  /// Unregistration: only when the script is leaving the wallet (Close).
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(data) { data == initial_state_data(terms) },
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    validate_collect(self, wallet, wallet_token_name, own_hash, terms)
  }

  else(_) {
    fail
  }
}

fn initial_state_data(terms: OrderTerms) -> Data {
  let data: Data = initial_state(terms)
  data
}

/// One collection from one farmer. Holds when:
/// - the transaction has a finite validity range ending by the deadline;
/// - the state's fingerprint is unchanged and exactly one farmer's tally grew,
///   by `units > 0` and by exactly the advance owed for them;
/// - the order's total stays within `max_units`, and one receipt is added;
/// - that farmer and the collector both signed;
/// - the wallet loses exactly the advance, in the order's currency, which goes
///   to that farmer (and a token-priced wallet keeps its ADA);
/// - the escrow still holds the full order value (less advances paid so far).
fn validate_collect(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
  terms: OrderTerms,
) -> Bool {
  expect Finite(_) = self.validity_range.lower_bound.bound_type
  expect Finite(upper) = self.validity_range.upper_bound.bound_type
  expect current: OrderState = withdrawal.own_withdrawal_data_in(
    self,
    wallet,
    wallet_token_name,
    own_hash,
  )
  expect next: OrderState = withdrawal.own_withdrawal_data(
    self,
    wallet,
    wallet_token_name,
    own_hash,
  )
  expect [(farmer, units, advance)] = changed_tallies(
    terms,
    terms.farmers,
    current.tallies,
    next.tallies,
  )
  let value_in = checks.sum_at_credential(
    list.map(self.inputs, fn(input) { input.output }),
    wallet,
    wallet_token_name,
  )
  let value_out = checks.sum_at_credential(
    self.outputs,
    wallet,
    wallet_token_name,
  )
  let wallet_in = amount_of(value_in, terms.currency)
  let wallet_out = amount_of(value_out, terms.currency)
  // For a token-priced order, the wallet's own ADA stays put.
  let ada_kept = terms.currency == ada || assets.lovelace_of(value_out) >= assets.lovelace_of(
    value_in,
  )
  // An ADA wallet also keeps its minimum ADA on top of the order value.
  let reserve = if terms.currency == ada {
    min_wallet_lovelace
  } else {
    0
  }
  let advanced_so_far = list.foldl(
    current.tallies,
    0,
    fn(tally, acc) { acc + tally.advanced },
  )
  and {
    upper <= terms.deadline,
    next.terms_hash == current.terms_hash,
    next.total_collected == current.total_collected + units,
    next.total_collected <= terms.max_units,
    next.receipts == current.receipts + 1,
    signed_by(self, farmer.pkh),
    signed_by(self, terms.collector),
    wallet_in - wallet_out == advance,
    ada_kept,
    advance == 0 || paid_at_least(self, farmer.address, terms.currency, advance),
    wallet_in + advanced_so_far >= terms.max_units * terms.buyer_price_per_unit + reserve,
  }
}

/// The tallies that differ between `current` and `next`, as
/// `(farmer, units delivered, advance owed)`. Fails unless the three lists
/// line up and every change is a delivery of `units > 0` with exactly the
/// matching advance.
fn changed_tallies(
  terms: OrderTerms,
  farmers: List<Farmer>,
  current: List<Tally>,
  next: List<Tally>,
) -> List<(Farmer, Int, Int)> {
  when farmers is {
    [] -> {
      expect [] = current
      expect [] = next
      []
    }
    [farmer, ..other_farmers] -> {
      expect [before, ..other_current] = current
      expect [after, ..other_next] = next
      let rest = changed_tallies(
        terms,
        other_farmers,
        other_current,
        other_next,
      )
      if before == after {
        rest
      } else {
        let units = after.collected - before.collected
        let advance = advance_for(terms, units)
        expect units > 0
        expect after.advanced - before.advanced == advance
        [(farmer, units, advance), ..rest]
      }
    }
  }
}
