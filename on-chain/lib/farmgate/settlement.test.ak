//// Tests for the settlement arithmetic and order-terms validation.
////
//// Prices are in lovelace (1 ADA = 1_000_000 lovelace). The fixture order:
//// buyer pays 10 ADA per unit, farmers are paid 8 ADA per unit, at most 1000
//// units, 1% platform fee. Escrows hold the full order value plus the
//// wallet's 1.5 ADA minimum.

use aiken/collection/list
use cardano/address
use cardano/transaction.{OutputReference}
use farmgate/settlement.{Settlement, advance_for, settle}
use farmgate/types.{Farmer, OrderState, OrderTerms, Tally, ada, terms_valid}

const buyer_pkh = #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0"

const coop_pkh = #"c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0"

// Farmgate's own key: every order pays its 1% fee here.
const fee_pkh = types.platform_fee_pkh

const farmer_a = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const farmer_b = #"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2"

fn farmer(pkh: ByteArray) -> Farmer {
  Farmer { pkh, address: address.from_verification_key(pkh) }
}

fn terms_with(
  advance_pct: Int,
  farmer_price: Int,
  farmers: List<Farmer>,
) -> OrderTerms {
  OrderTerms {
    seed: OutputReference { transaction_id: #"5eed", output_index: 0 },
    product: "produce",
    unit: "kg",
    currency: ada,
    buyer: buyer_pkh,
    buyer_address: address.from_verification_key(buyer_pkh),
    coop_address: address.from_verification_key(coop_pkh),
    collector: coop_pkh,
    arbiter: fee_pkh,
    fee_address: address.from_verification_key(fee_pkh),
    settings_policy: #"5e771465",
    settings_token_name: "settings",
    buyer_price_per_unit: 10_000_000,
    farmer_price_per_unit: farmer_price,
    max_units: 1000,
    advance_pct,
    fee_bps: 100,
    deadline: 1_800_000_000_000,
    farmers,
  }
}

fn terms(advance_pct: Int, farmers: List<Farmer>) -> OrderTerms {
  terms_with(advance_pct, 8_000_000, farmers)
}

fn state(tallies: List<Tally>) -> OrderState {
  OrderState {
    terms_hash: #"",
    tallies,
    total_collected: list.foldl(tallies, 0, fn(t, acc) { acc + t.collected }),
    receipts: list.length(tallies),
  }
}

// One farmer delivered all 1000 units at a 60% advance: 4_800 ADA already paid.
test settle_full_accept_60pct() {
  let t = terms(60, [farmer(farmer_a)])
  let s = state([Tally { collected: 1000, advanced: 4_800_000_000 }])
  settle(t, s, 1000, 5_201_500_000) == Settlement {
    farmer_payouts: [3_200_000_000],
    fee: 100_000_000,
    coop: 1_900_000_000,
    buyer: 1_500_000,
  }
}

// Buyer and board agree nothing was acceptable: farmers keep their advance,
// the co-op gets nothing, the buyer gets back everything still in escrow.
test settle_reject_all_after_advance() {
  let t = terms(60, [farmer(farmer_a)])
  let s = state([Tally { collected: 1000, advanced: 4_800_000_000 }])
  settle(t, s, 0, 5_201_500_000) == Settlement {
    farmer_payouts: [0],
    fee: 0,
    coop: 0,
    buyer: 5_201_500_000,
  }
}

// The worked shortfall example from the design (§9b): 300 of 1000 accepted.
test settle_spec_shortfall_example() {
  let t = terms(60, [farmer(farmer_a)])
  let s = state([Tally { collected: 1000, advanced: 4_800_000_000 }])
  settle(t, s, 300, 5_201_500_000) == Settlement {
    farmer_payouts: [0],
    fee: 30_000_000,
    coop: 0,
    buyer: 5_171_500_000,
  }
}

// 0% advance (pay after sale): the farmer is paid in full only at settlement.
test settle_zero_advance() {
  let t = terms(0, [farmer(farmer_a)])
  let s = state([Tally { collected: 1000, advanced: 0 }])
  settle(t, s, 1000, 10_001_500_000) == Settlement {
    farmer_payouts: [8_000_000_000],
    fee: 100_000_000,
    coop: 1_900_000_000,
    buyer: 1_500_000,
  }
}

// Two farmers, 50% advance, half the order accepted: the shortfall is shared
// pro-rata, and the advances already cover each farmer's entitlement.
test settle_two_farmers_pro_rata() {
  let t = terms(50, [farmer(farmer_a), farmer(farmer_b)])
  let s = state(
    [
      Tally { collected: 600, advanced: 2_400_000_000 },
      Tally { collected: 400, advanced: 1_600_000_000 },
    ],
  )
  settle(t, s, 500, 6_001_500_000) == Settlement {
    farmer_payouts: [0, 0],
    fee: 50_000_000,
    coop: 950_000_000,
    buyer: 5_001_500_000,
  }
}

test advance_for_floors() {
  advance_for(terms(33, [farmer(farmer_a)]), 7) == 18_480_000
}

test terms_valid_fixture() {
  terms_valid(terms(60, [farmer(farmer_a), farmer(farmer_b)]))
}

// Farmer price too close to the buyer price to also cover the 1% fee.
test terms_invalid_price_spread() {
  !terms_valid(terms_with(60, 9_950_000, [farmer(farmer_a)]))
}

test terms_invalid_duplicate_farmer() {
  !terms_valid(terms(60, [farmer(farmer_a), farmer(farmer_a)]))
}

test terms_invalid_farmer_is_buyer() {
  !terms_valid(terms(60, [farmer(buyer_pkh)]))
}

test terms_invalid_advance_over_100() {
  !terms_valid(terms(101, [farmer(farmer_a)]))
}

test terms_invalid_no_farmers() {
  !terms_valid(terms(60, []))
}

// The 1% platform fee must go to Farmgate: an order that pays it anywhere
// else can't be opened, even by a co-op and buyer who build their own
// transaction.
test terms_invalid_fee_not_to_farmgate() {
  !terms_valid(
    OrderTerms {
      ..terms(60, [farmer(farmer_a)]),
      fee_address: address.from_verification_key(
        #"fefefefefefefefefefefefefefefefefefefefefefefefefefefefe",
      ),
    },
  )
}

test terms_invalid_fee_not_one_percent() {
  and {
    !terms_valid(OrderTerms { ..terms(60, [farmer(farmer_a)]), fee_bps: 0 }),
    !terms_valid(OrderTerms { ..terms(60, [farmer(farmer_a)]), fee_bps: 99 }),
    !terms_valid(OrderTerms { ..terms(60, [farmer(farmer_a)]), fee_bps: 101 }),
  }
}

// The order fingerprint of the 60% one-farmer fixture. The off-chain code
// (off-chain/src/terms.test.ts) must compute exactly this value.
test fixture_terms_hash() {
  types.terms_hash(terms(60, [farmer(farmer_a)])) == #"e43ee70b26889dbcb13f83f4ace8fc89bffef5f76f16b12c1fbe80215dd55f37"
}
