//// Tests for `order_admin`: the order wallet's admin, which authorises
//// opening, settling and refunding an order, and nothing else.
////
//// Fixture: 1000 units at 10 ADA, farmers paid 8 ADA, 60% advance, two
//// farmers. The co-op board is three keys, any two of which must sign.

use aiken/collection/list
use aiken/interval
use cardano/address.{Address, Script, from_script}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, ValidityRange,
  placeholder,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use contracts_library/smart_wallet/types.{WalletConfig,
  WalletDatum} as wallet_types
use farmgate/types.{
  AdminAction, Currency, Farmer, Open, OrderState, OrderTerms, Refund, Settle,
  Tally, ada, initial_state, terms_hash,
}
use order_admin

const wallet_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const wallet_token = "ORDER"

const admin_hash = #"adadadadadadadadadadadadadadadadadadadadadadadadadadadad"

const rules_hash = #"0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d"

const allow_list_hash =
  #"a11a11a11a11a11a11a11a11a11a11a11a11a11a11a11a11a11a11a1"

const deposit_list_hash =
  #"dededededededededededededededededededededededededededede"

const settings_policy =
  #"5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const buyer_pkh = #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0"

const coop_pkh = #"c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0"

const arbiter_pkh = #"abababababababababababababababababababababababababababab"

// Farmgate's own key: every order pays its 1% fee here.
const fee_pkh = types.platform_fee_pkh

const farmer_a = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const farmer_b = #"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2"

const board_1 = #"d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1"

const board_2 = #"d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2"

const board_3 = #"d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3"

const deadline = 1_800_000_000_000

const funded = 10_001_500_000

fn addr(pkh: ByteArray) -> Address {
  address.from_verification_key(pkh)
}

fn farmer(pkh: ByteArray) -> Farmer {
  Farmer { pkh, address: addr(pkh) }
}

fn order_terms() -> OrderTerms {
  OrderTerms {
    seed: OutputReference { transaction_id: #"5eed", output_index: 0 },
    product: "produce",
    unit: "kg",
    currency: ada,
    buyer: buyer_pkh,
    buyer_address: addr(buyer_pkh),
    coop_address: addr(coop_pkh),
    collector: coop_pkh,
    arbiter: arbiter_pkh,
    fee_address: addr(fee_pkh),
    settings_policy,
    settings_token_name: "settings",
    buyer_price_per_unit: 10_000_000,
    farmer_price_per_unit: 8_000_000,
    max_units: 1000,
    advance_pct: 60,
    fee_bps: 100,
    deadline,
    farmers: [farmer(farmer_a), farmer(farmer_b)],
  }
}

/// Farmer A delivered 600 units, farmer B 400, both advanced 60%.
fn delivered_state() -> OrderState {
  OrderState {
    terms_hash: terms_hash(order_terms()),
    tallies: [Tally(600, 2_880_000_000), Tally(400, 1_920_000_000)],
    total_collected: 1000,
    receipts: 2,
  }
}

/// What is left in escrow after those advances.
const after_advances = 5_201_500_000

// ------------------------------------------------------------------ builders

fn wallet_datum(spenders: Pairs<ByteArray, Data>) -> WalletDatum {
  let stateless: Data = 0
  WalletDatum { spenders, depositors: [Pair(deposit_list_hash, stateless)] }
}

fn standard_spenders(state: OrderState) -> Pairs<ByteArray, Data> {
  let state_data: Data = state
  let stateless: Data = 0
  [Pair(rules_hash, state_data), Pair(allow_list_hash, stateless)]
}

fn wallet_output(datum: WalletDatum, lovelace: Int) -> Output {
  Output {
    address: from_script(wallet_policy),
    value: assets.from_lovelace(lovelace)
      |> assets.add(wallet_policy, wallet_token, 1),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn wallet_input(state: OrderState, lovelace: Int) -> Input {
  Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 0 },
    output: wallet_output(wallet_datum(standard_spenders(state)), lovelace),
  }
}

fn settings_input() -> Input {
  let config: Data = WalletConfig {
    members: [board_1, board_2, board_3],
    threshold: 2,
  }
  Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 9 },
    output: Output {
      address: from_script(settings_policy),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(settings_policy, "settings", 1),
      datum: InlineDatum(
        SettingsDatum { current: config, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

fn pay(to: Address, lovelace: Int) -> Output {
  Output {
    address: to,
    value: assets.from_lovelace(lovelace),
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

fn admin(action: AdminAction, tx: Transaction) -> Bool {
  order_admin.order_admin.withdraw(
    order_terms(),
    action,
    Script(admin_hash),
    tx,
  )
}

fn before_deadline() -> ValidityRange {
  interval.between(1_000_000, 2_000_000)
}

fn after_deadline() -> ValidityRange {
  interval.between(deadline + 1, deadline + 100_000)
}

// ---------------------------------------------------------------------- Open

fn open_tx(
  spenders: Pairs<ByteArray, Data>,
  signers: List<ByteArray>,
) -> Transaction {
  Transaction {
    ..placeholder,
    reference_inputs: [settings_input()],
    outputs: [wallet_output(wallet_datum(spenders), 1_500_000)],
    mint: assets.from_asset(wallet_policy, wallet_token, 1),
    extra_signatories: signers,
    validity_range: before_deadline(),
  }
}

test open_valid() {
  admin(
    Open,
    open_tx(
      standard_spenders(initial_state(order_terms())),
      [buyer_pkh, board_1, board_2],
    ),
  )
}

// Opening an order whose platform fee goes anywhere but Farmgate is refused,
// whoever signs it.
test fail_open_fee_not_to_farmgate() fail {
  let t = OrderTerms {
    ..order_terms(),
    fee_address: addr(
      #"fefefefefefefefefefefefefefefefefefefefefefefefefefefefe",
    ),
  }
  order_admin.order_admin.withdraw(
    t,
    Open,
    Script(admin_hash),
    open_tx(standard_spenders(initial_state(t)), [buyer_pkh, board_1, board_2]),
  )
}

test fail_open_without_buyer() fail {
  admin(
    Open,
    open_tx(standard_spenders(initial_state(order_terms())), [board_1, board_2]),
  )
}

test fail_open_without_board() fail {
  admin(
    Open,
    open_tx(
      standard_spenders(initial_state(order_terms())),
      [buyer_pkh, board_1],
    ),
  )
}

test fail_open_extra_spender() fail {
  let stateless: Data = 0
  admin(
    Open,
    open_tx(
      list.concat(
        standard_spenders(initial_state(order_terms())),
        [Pair(#"eeee", stateless)],
      ),
      [buyer_pkh, board_1, board_2],
    ),
  )
}

test fail_open_with_collections_already_recorded() fail {
  admin(
    Open,
    open_tx(standard_spenders(delivered_state()), [buyer_pkh, board_1, board_2]),
  )
}

test fail_open_after_deadline() fail {
  admin(
    Open,
    Transaction {
      ..open_tx(
        standard_spenders(initial_state(order_terms())),
        [buyer_pkh, board_1, board_2],
      ),
      validity_range: interval.between(deadline - 1000, deadline),
    },
  )
}

test fail_open_deposit_rule_with_data() fail {
  let state_data: Data = initial_state(order_terms())
  admin(
    Open,
    Transaction {
      ..open_tx(
        standard_spenders(initial_state(order_terms())),
        [buyer_pkh, board_1, board_2],
      ),
      outputs: [
        wallet_output(
          WalletDatum {
            spenders: standard_spenders(initial_state(order_terms())),
            depositors: [Pair(deposit_list_hash, state_data)],
          },
          1_500_000,
        ),
      ],
    },
  )
}

// -------------------------------------------------------------------- Settle

fn close_tx(
  state: OrderState,
  wallet_lovelace: Int,
  payments: List<Output>,
  signers: List<ByteArray>,
  range: ValidityRange,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [wallet_input(state, wallet_lovelace)],
    reference_inputs: [settings_input()],
    outputs: payments,
    mint: assets.from_asset(wallet_policy, wallet_token, -1),
    extra_signatories: signers,
    validity_range: range,
  }
}

/// Settlement of the delivered order with all 1000 units accepted:
/// A is owed 4_800 ADA less 2_880 advanced, B 3_200 less 1_920.
fn full_settlement() -> List<Output> {
  [
    pay(addr(farmer_a), 1_920_000_000),
    pay(addr(farmer_b), 1_280_000_000),
    pay(addr(fee_pkh), 100_000_000),
    pay(addr(coop_pkh), 1_900_000_000),
    pay(addr(buyer_pkh), 1_500_000),
  ]
}

test settle_agreement_pays_all() {
  admin(
    Settle { accepted_units: 1000 },
    close_tx(
      delivered_state(),
      after_advances,
      full_settlement(),
      [buyer_pkh, board_1, board_2],
      before_deadline(),
    ),
  )
}

// Half accepted: advances already cover both farmers' entitlement, so they
// get nothing more; co-op 150 ADA, fee 50 ADA, buyer the rest.
test settle_dispute_arbiter_and_coop() {
  admin(
    Settle { accepted_units: 500 },
    close_tx(
      delivered_state(),
      after_advances,
      [
        pay(addr(fee_pkh), 50_000_000),
        pay(addr(coop_pkh), 150_000_000),
        pay(addr(buyer_pkh), 5_001_500_000),
      ],
      [arbiter_pkh, board_1, board_3],
      before_deadline(),
    ),
  )
}

// Arbiter and buyer, with no settings UTxO in the transaction at all.
test settle_dispute_arbiter_and_buyer() {
  admin(
    Settle { accepted_units: 1000 },
    Transaction {
      ..close_tx(
        delivered_state(),
        after_advances,
        full_settlement(),
        [arbiter_pkh, buyer_pkh],
        before_deadline(),
      ),
      reference_inputs: [],
    },
  )
}

test fail_settle_buyer_alone() fail {
  admin(
    Settle { accepted_units: 1000 },
    close_tx(
      delivered_state(),
      after_advances,
      full_settlement(),
      [buyer_pkh],
      before_deadline(),
    ),
  )
}

test fail_settle_board_alone() fail {
  admin(
    Settle { accepted_units: 1000 },
    close_tx(
      delivered_state(),
      after_advances,
      full_settlement(),
      [board_1, board_2],
      before_deadline(),
    ),
  )
}

test fail_settle_underpays_farmer() fail {
  admin(
    Settle { accepted_units: 1000 },
    close_tx(
      delivered_state(),
      after_advances,
      [
        pay(addr(farmer_a), 1_920_000_000 - 1),
        pay(addr(farmer_b), 1_280_000_000),
        pay(addr(fee_pkh), 100_000_000),
        pay(addr(coop_pkh), 1_900_000_000 + 1),
        pay(addr(buyer_pkh), 1_500_000),
      ],
      [buyer_pkh, board_1, board_2],
      before_deadline(),
    ),
  )
}

test fail_settle_pays_stranger() fail {
  admin(
    Settle { accepted_units: 1000 },
    close_tx(
      delivered_state(),
      after_advances,
      [
        pay(addr(farmer_a), 1_920_000_000),
        pay(addr(farmer_b), 1_280_000_000),
        pay(addr(fee_pkh), 100_000_000),
        pay(addr(coop_pkh), 1_900_000_000),
        pay(addr(buyer_pkh), 1_500_000 - 1),
        pay(addr(#"eeee"), 1),
      ],
      [buyer_pkh, board_1, board_2],
      before_deadline(),
    ),
  )
}

// Accepting 1001 of 1000 collected units. The payments below are exactly what
// the formula would give for 1001, so the only thing that can reject this is
// the rule that you cannot accept more than was collected.
test fail_settle_accept_more_than_collected() fail {
  admin(
    Settle { accepted_units: 1001 },
    close_tx(
      delivered_state(),
      after_advances,
      [
        pay(addr(farmer_a), 1_924_800_000),
        pay(addr(farmer_b), 1_283_200_000),
        pay(addr(fee_pkh), 100_100_000),
        pay(addr(coop_pkh), 1_901_900_000),
      ],
      [buyer_pkh, board_1, board_2],
      before_deadline(),
    ),
  )
}

test fail_settle_underpays_coop() fail {
  admin(
    Settle { accepted_units: 1000 },
    close_tx(
      delivered_state(),
      after_advances,
      [
        pay(addr(farmer_a), 1_920_000_000),
        pay(addr(farmer_b), 1_280_000_000),
        pay(addr(fee_pkh), 100_000_000),
        pay(addr(coop_pkh), 1_900_000_000 - 1),
        pay(addr(buyer_pkh), 1_500_000 + 1),
      ],
      [buyer_pkh, board_1, board_2],
      before_deadline(),
    ),
  )
}

test fail_settle_skips_fee() fail {
  admin(
    Settle { accepted_units: 1000 },
    close_tx(
      delivered_state(),
      after_advances,
      [
        pay(addr(farmer_a), 1_920_000_000),
        pay(addr(farmer_b), 1_280_000_000),
        pay(addr(coop_pkh), 2_000_000_000),
        pay(addr(buyer_pkh), 1_500_000),
      ],
      [buyer_pkh, board_1, board_2],
      before_deadline(),
    ),
  )
}

// -------------------------------------------------------------------- Refund

test refund_after_deadline_no_collections() {
  admin(
    Refund,
    Transaction {
      ..close_tx(
        initial_state(order_terms()),
        funded,
        [pay(addr(buyer_pkh), funded)],
        [],
        after_deadline(),
      ),
      reference_inputs: [],
    },
  )
}

test refund_cancel_buyer_and_board() {
  admin(
    Refund,
    close_tx(
      initial_state(order_terms()),
      funded,
      [pay(addr(buyer_pkh), funded)],
      [buyer_pkh, board_1, board_2],
      before_deadline(),
    ),
  )
}

test fail_refund_after_collection() fail {
  admin(
    Refund,
    close_tx(
      delivered_state(),
      after_advances,
      [pay(addr(buyer_pkh), after_advances)],
      [buyer_pkh, board_1, board_2],
      after_deadline(),
    ),
  )
}

test fail_refund_before_deadline_buyer_only() fail {
  admin(
    Refund,
    close_tx(
      initial_state(order_terms()),
      funded,
      [pay(addr(buyer_pkh), funded)],
      [buyer_pkh],
      before_deadline(),
    ),
  )
}

test fail_refund_short_to_buyer() fail {
  admin(
    Refund,
    close_tx(
      initial_state(order_terms()),
      funded,
      [pay(addr(buyer_pkh), funded - 1), pay(addr(coop_pkh), 1)],
      [buyer_pkh, board_1, board_2],
      before_deadline(),
    ),
  )
}

// ------------------------------------------------- never UpdatePermissions

// No wallet token minted or burned: this is not an Open, Settle or Refund
// (for example, an attempt to rewrite the wallet's rules), so it is refused.
test fail_admin_without_mint_or_burn() fail {
  admin(
    Settle { accepted_units: 1000 },
    Transaction {
      ..close_tx(
        delivered_state(),
        after_advances,
        full_settlement(),
        [buyer_pkh, board_1, board_2],
        before_deadline(),
      ),
      mint: assets.zero,
    },
  )
}

// ------------------------------------------------------------ stablecoin

const usd_policy = #"0d011a40d011a40d011a40d011a40d011a40d011a40d011a40d011a4"

const usd_name = "tUSD"

fn usd_terms() -> OrderTerms {
  OrderTerms {
    ..order_terms(),
    currency: Currency { policy: usd_policy, name: usd_name },
  }
}

fn usd_state() -> OrderState {
  OrderState { ..delivered_state(), terms_hash: terms_hash(usd_terms()) }
}

fn usd_admin(action: AdminAction, tx: Transaction) -> Bool {
  order_admin.order_admin.withdraw(usd_terms(), action, Script(admin_hash), tx)
}

fn pay_usd(to: Address, dollars: Int) -> Output {
  Output {
    address: to,
    value: assets.merge(
      assets.from_lovelace(1_200_000),
      assets.from_asset(usd_policy, usd_name, dollars),
    ),
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

/// The delivered order's wallet holding `dollars` of the token and 5 ADA.
fn usd_close_tx(
  state: OrderState,
  dollars: Int,
  payments: List<Output>,
  signers: List<ByteArray>,
) -> Transaction {
  let tx = close_tx(state, 5_000_000, payments, signers, before_deadline())
  expect [input] = tx.inputs
  Transaction {
    ..tx,
    inputs: [
      Input {
        ..input,
        output: Output {
          ..input.output,
          value: assets.merge(
            input.output.value,
            assets.from_asset(usd_policy, usd_name, dollars),
          ),
        },
      },
    ],
  }
}

// Same order as `settle_agreement_pays_all`, priced in the token: the
// wallet holds 5_200 dollars after advances.
const usd_after_advances = 5_200_000_000

test settle_usd_pays_tokens() {
  usd_admin(
    Settle { accepted_units: 1000 },
    usd_close_tx(
      usd_state(),
      usd_after_advances,
      [
        pay_usd(addr(farmer_a), 1_920_000_000),
        pay_usd(addr(farmer_b), 1_280_000_000),
        pay_usd(addr(fee_pkh), 100_000_000),
        pay_usd(addr(coop_pkh), 1_900_000_000),
      ],
      [buyer_pkh, board_1, board_2],
    ),
  )
}

test fail_settle_usd_farmer_paid_in_ada() fail {
  usd_admin(
    Settle { accepted_units: 1000 },
    usd_close_tx(
      usd_state(),
      usd_after_advances,
      [
        pay(addr(farmer_a), 1_920_000_000),
        pay_usd(addr(farmer_b), 1_280_000_000),
        pay_usd(addr(fee_pkh), 100_000_000),
        pay_usd(addr(coop_pkh), 1_900_000_000),
      ],
      [buyer_pkh, board_1, board_2],
    ),
  )
}

test refund_usd_returns_tokens() {
  let fresh = initial_state(usd_terms())
  usd_admin(
    Refund,
    usd_close_tx(
      fresh,
      10_000_000_000,
      [pay_usd(addr(buyer_pkh), 10_000_000_000)],
      [buyer_pkh, board_1, board_2],
    ),
  )
}

test fail_refund_usd_short() fail {
  let fresh = initial_state(usd_terms())
  usd_admin(
    Refund,
    usd_close_tx(
      fresh,
      10_000_000_000,
      [pay_usd(addr(buyer_pkh), 9_999_999_999)],
      [buyer_pkh, board_1, board_2],
    ),
  )
}
