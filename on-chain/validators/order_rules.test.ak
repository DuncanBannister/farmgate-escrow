//// Tests for `order_rules`: the rule script that guards every collection.
////
//// The fixture is a funded order (1000 units at 10 ADA, farmers paid 8 ADA,
//// 60% advance) with two farmers. A valid collection is built once; each
//// failing test changes exactly one thing about it.

use aiken/collection/list
use aiken/interval
use cardano/address.{Address, Script, from_script}
use cardano/assets
use cardano/certificate.{RegisterCredential}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, ValidityRange,
  placeholder,
}
use contracts_library/smart_wallet/types.{WalletDatum} as wallet_types
use farmgate/types.{
  Currency, Farmer, OrderState, OrderTerms, Tally, ada, initial_state,
  terms_hash,
}
use order_rules

const wallet_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const wallet_token = "ORDER"

const own_hash = #"0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d"

const allow_list_hash =
  #"a11a11a11a11a11a11a11a11a11a11a11a11a11a11a11a11a11a11a1"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const buyer_pkh = #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0"

const collector_pkh =
  #"c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0"

// Farmgate's own key: every order pays its 1% fee here.
const fee_pkh = types.platform_fee_pkh

const farmer_a = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const farmer_b = #"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2"

const deadline = 1_800_000_000_000

/// Full order value plus the wallet's 1.5 ADA minimum.
const funded = 10_001_500_000

fn farmer(pkh: ByteArray) -> Farmer {
  Farmer { pkh, address: address.from_verification_key(pkh) }
}

/// A test dollar token: the order is priced in it instead of ADA.
const usd_policy = #"0d011a40d011a40d011a40d011a40d011a40d011a40d011a40d011a4"

const usd_name = "tUSD"

fn usd_terms(advance_pct: Int) -> OrderTerms {
  OrderTerms {
    ..order_terms(advance_pct),
    currency: Currency { policy: usd_policy, name: usd_name },
  }
}

fn usd(amount: Int) -> assets.Assets {
  assets.from_asset(usd_policy, usd_name, amount)
}

fn order_terms(advance_pct: Int) -> OrderTerms {
  OrderTerms {
    seed: OutputReference { transaction_id: #"5eed", output_index: 0 },
    product: "produce",
    unit: "kg",
    currency: ada,
    buyer: buyer_pkh,
    buyer_address: address.from_verification_key(buyer_pkh),
    coop_address: address.from_verification_key(collector_pkh),
    collector: collector_pkh,
    arbiter: fee_pkh,
    fee_address: address.from_verification_key(fee_pkh),
    settings_policy: #"5e771465",
    settings_token_name: "settings",
    buyer_price_per_unit: 10_000_000,
    farmer_price_per_unit: 8_000_000,
    max_units: 1000,
    advance_pct,
    fee_bps: 100,
    deadline,
    farmers: [farmer(farmer_a), farmer(farmer_b)],
  }
}

fn wallet_output(state: OrderState, lovelace: Int) -> Output {
  let state_data: Data = state
  let stateless: Data = 0
  Output {
    address: from_script(wallet_policy),
    value: assets.from_lovelace(lovelace)
      |> assets.add(wallet_policy, wallet_token, 1),
    datum: InlineDatum(
      WalletDatum {
        spenders: [Pair(own_hash, state_data), Pair(allow_list_hash, stateless)],
        depositors: [],
      },
    ),
    reference_script: None,
  }
}

/// A stablecoin order's wallet: 5 ADA plus `dollars` of the test token.
fn usd_wallet_output(state: OrderState, dollars: Int) -> Output {
  let base = wallet_output(state, 5_000_000)
  Output { ..base, value: assets.merge(base.value, usd(dollars)) }
}

fn pay_usd(to: Address, dollars: Int) -> Output {
  Output {
    address: to,
    value: assets.merge(assets.from_lovelace(1_200_000), usd(dollars)),
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

fn usd_collect_tx(
  current: OrderState,
  next: OrderState,
  dollars_in: Int,
  dollars_out: Int,
  payments: List<Output>,
) -> Transaction {
  let tx = collect_tx(
    current,
    next,
    0,
    0,
    payments,
    [farmer_a, collector_pkh],
    during_order(),
  )
  expect [input] = tx.inputs
  Transaction {
    ..tx,
    inputs: [Input { ..input, output: usd_wallet_output(current, dollars_in) }],
    outputs: list.concat(payments, [usd_wallet_output(next, dollars_out)]),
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

/// A collection transaction: the wallet goes from `current` to `next`, losing
/// `wallet_in - wallet_out` lovelace, with extra `payments` and `signers`.
fn collect_tx(
  current: OrderState,
  next: OrderState,
  wallet_in: Int,
  wallet_out: Int,
  payments: List<Output>,
  signers: List<ByteArray>,
  range: ValidityRange,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: OutputReference {
          transaction_id: tx_id,
          output_index: 0,
        },
        output: wallet_output(current, wallet_in),
      },
    ],
    outputs: list.concat(payments, [wallet_output(next, wallet_out)]),
    extra_signatories: signers,
    validity_range: range,
  }
}

fn during_order() -> ValidityRange {
  interval.between(1_000_000, 2_000_000)
}

fn withdraw(terms: OrderTerms, tx: Transaction) -> Bool {
  order_rules.order_rules.withdraw(
    Script(wallet_policy),
    wallet_token,
    terms,
    0,
    Script(own_hash),
    tx,
  )
}

/// State after farmer A delivers `units` (and is advanced `advanced`).
fn after_a(terms: OrderTerms, units: Int, advanced: Int) -> OrderState {
  OrderState {
    terms_hash: terms_hash(terms),
    tallies: [Tally { collected: units, advanced }, Tally(0, 0)],
    total_collected: units,
    receipts: 1,
  }
}

fn after_b(terms: OrderTerms, units: Int, advanced: Int) -> OrderState {
  OrderState {
    terms_hash: terms_hash(terms),
    tallies: [Tally(0, 0), Tally { collected: units, advanced }],
    total_collected: units,
    receipts: 1,
  }
}

// 100 units at 8 ADA with a 60% advance: farmer A is paid 480 ADA now.
const advance_100 = 480_000_000

// ------------------------------------------------------------------ passing

test collect_first_delivery_pays_advance() {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      funded,
      funded - advance_100,
      [pay(address.from_verification_key(farmer_a), advance_100)],
      [farmer_a, collector_pkh],
      during_order(),
    ),
  )
}

test collect_farmer_b_pays_advance() {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_b(t, 100, advance_100),
      funded,
      funded - advance_100,
      [pay(address.from_verification_key(farmer_b), advance_100)],
      [farmer_b, collector_pkh],
      during_order(),
    ),
  )
}

test collect_zero_pct_records_receipt() {
  let t = order_terms(0)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, 0),
      funded,
      funded,
      [],
      [farmer_a, collector_pkh],
      during_order(),
    ),
  )
}

test collect_second_delivery_adds_up() {
  let t = order_terms(60)
  let current = after_a(t, 100, advance_100)
  let next = OrderState {
    ..current,
    tallies: [Tally(150, advance_100 + 240_000_000), Tally(0, 0)],
    total_collected: 150,
    receipts: 2,
  }
  withdraw(
    t,
    collect_tx(
      current,
      next,
      funded - advance_100,
      funded - advance_100 - 240_000_000,
      [pay(address.from_verification_key(farmer_a), 240_000_000)],
      [farmer_a, collector_pkh],
      during_order(),
    ),
  )
}

// ------------------------------------------------------------------ failing

test fail_collect_without_farmer_sig() fail {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      funded,
      funded - advance_100,
      [pay(address.from_verification_key(farmer_a), advance_100)],
      [collector_pkh],
      during_order(),
    ),
  )
}

test fail_collect_without_collector_sig() fail {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      funded,
      funded - advance_100,
      [pay(address.from_verification_key(farmer_a), advance_100)],
      [farmer_a],
      during_order(),
    ),
  )
}

test fail_collect_over_max_units() fail {
  let t = order_terms(60)
  let advance = 4_804_800_000
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 1001, advance),
      funded,
      funded - advance,
      [pay(address.from_verification_key(farmer_a), advance)],
      [farmer_a, collector_pkh],
      during_order(),
    ),
  )
}

test fail_collect_two_farmers_changed() fail {
  let t = order_terms(60)
  let next = OrderState {
    ..after_a(t, 100, advance_100),
    tallies: [Tally(100, advance_100), Tally(100, advance_100)],
    total_collected: 200,
  }
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      next,
      funded,
      funded - 2 * advance_100,
      [
        pay(address.from_verification_key(farmer_a), advance_100),
        pay(address.from_verification_key(farmer_b), advance_100),
      ],
      [farmer_a, farmer_b, collector_pkh],
      during_order(),
    ),
  )
}

test fail_collect_advance_overpaid() fail {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      funded,
      funded - advance_100 - 1,
      [pay(address.from_verification_key(farmer_a), advance_100 + 1)],
      [farmer_a, collector_pkh],
      during_order(),
    ),
  )
}

test fail_collect_advance_to_wrong_address() fail {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      funded,
      funded - advance_100,
      [pay(address.from_verification_key(farmer_b), advance_100)],
      [farmer_a, collector_pkh],
      during_order(),
    ),
  )
}

test fail_collect_after_deadline() fail {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      funded,
      funded - advance_100,
      [pay(address.from_verification_key(farmer_a), advance_100)],
      [farmer_a, collector_pkh],
      interval.between(deadline, deadline + 1),
    ),
  )
}

test fail_collect_unbounded() fail {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      funded,
      funded - advance_100,
      [pay(address.from_verification_key(farmer_a), advance_100)],
      [farmer_a, collector_pkh],
      interval.after(1_000_000),
    ),
  )
}

test fail_collect_when_underfunded() fail {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      funded - 1,
      funded - 1 - advance_100,
      [pay(address.from_verification_key(farmer_a), advance_100)],
      [farmer_a, collector_pkh],
      during_order(),
    ),
  )
}

test fail_collect_terms_hash_changed() fail {
  let t = order_terms(60)
  withdraw(
    t,
    collect_tx(
      initial_state(t),
      OrderState { ..after_a(t, 100, advance_100), terms_hash: #"00" },
      funded,
      funded - advance_100,
      [pay(address.from_verification_key(farmer_a), advance_100)],
      [farmer_a, collector_pkh],
      during_order(),
    ),
  )
}

// ------------------------------------------------------------------ publish

fn publish(terms: OrderTerms, state: OrderState) -> Bool {
  order_rules.order_rules.publish(
    Script(wallet_policy),
    wallet_token,
    terms,
    0,
    RegisterCredential { credential: Script(own_hash), deposit: Never },
    Transaction { ..placeholder, outputs: [wallet_output(state, funded)] },
  )
}

test publish_accepts_initial_state() {
  let t = order_terms(60)
  publish(t, initial_state(t))
}

test publish_rejects_bad_initial_state() fail {
  let t = order_terms(60)
  publish(t, after_a(t, 100, advance_100))
}

// ------------------------------------------------------------ stablecoin

// Prices are in the token's smallest unit. Fully funded: 1000 units at 10.
const usd_funded = 10_000_000_000

test collect_usd_pays_advance_in_tokens() {
  let t = usd_terms(60)
  withdraw(
    t,
    usd_collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      usd_funded,
      usd_funded - advance_100,
      [pay_usd(address.from_verification_key(farmer_a), advance_100)],
    ),
  )
}

test fail_collect_usd_advance_paid_in_ada() fail {
  let t = usd_terms(60)
  withdraw(
    t,
    usd_collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      usd_funded,
      usd_funded - advance_100,
      [pay(address.from_verification_key(farmer_a), advance_100)],
    ),
  )
}

test fail_collect_usd_underfunded() fail {
  let t = usd_terms(60)
  withdraw(
    t,
    usd_collect_tx(
      initial_state(t),
      after_a(t, 100, advance_100),
      usd_funded - 1,
      usd_funded - 1 - advance_100,
      [pay_usd(address.from_verification_key(farmer_a), advance_100)],
    ),
  )
}

// The wallet's own ADA may not leak out alongside a token collection.
test fail_collect_usd_takes_wallet_ada() fail {
  let t = usd_terms(60)
  let tx = usd_collect_tx(
    initial_state(t),
    after_a(t, 100, advance_100),
    usd_funded,
    usd_funded - advance_100,
    [pay_usd(address.from_verification_key(farmer_a), advance_100)],
  )
  expect [payment, wallet] = tx.outputs
  withdraw(
    t,
    Transaction {
      ..tx,
      outputs: [
        payment,
        Output {
          ..wallet,
          value: assets.merge(wallet.value, assets.from_lovelace(-1_000_000)),
        },
      ],
    },
  )
}
