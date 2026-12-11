//// Farmgate Escrow: the money arithmetic. Pure functions, no transaction.
////
//// All amounts are lovelace and every division rounds down.

use aiken/collection/list
use farmgate/types.{OrderState, OrderTerms, Tally}

/// Who gets what when an order settles. `farmer_payouts` lines up with
/// `OrderTerms.farmers` and holds what each farmer is still owed after their
/// advance.
pub type Settlement {
  farmer_payouts: List<Int>,
  fee: Int,
  coop: Int,
  buyer: Int,
}

/// The advance a farmer receives for delivering `units` at collection.
pub fn advance_for(terms: OrderTerms, units: Int) -> Int {
  units * terms.farmer_price_per_unit * terms.advance_pct / 100
}

/// Settle an order on `accepted_units`, given the lovelace in the escrow.
///
/// - Each farmer is entitled to their share of the accepted quantity, pro-rata
///   to what they delivered: `accepted * collected * farmer_price / total`.
/// - They are paid that entitlement minus their advance, never below zero:
///   advances are never clawed back.
/// - The platform fee is `fee_bps` of the accepted value.
/// - The co-op keeps what is left of the accepted value, never below zero.
/// - The buyer receives everything else in the escrow. If advances exceed what
///   the accepted produce is worth, the buyer bears that shortfall (design
///   §9b, option (a)). This is the only place that rule lives.
pub fn settle(
  terms: OrderTerms,
  state: OrderState,
  accepted_units: Int,
  wallet_lovelace: Int,
) -> Settlement {
  let total = state.total_collected
  let entitlement =
    fn(tally: Tally) {
      if total == 0 {
        0
      } else {
        accepted_units * tally.collected * terms.farmer_price_per_unit / total
      }
    }
  let farmer_payouts =
    list.map(
      state.tallies,
      fn(tally) { max(0, entitlement(tally) - tally.advanced) },
    )
  let farmers_cost =
    list.foldl(
      state.tallies,
      0,
      fn(tally, acc) { acc + max(tally.advanced, entitlement(tally)) },
    )
  let accepted_value = accepted_units * terms.buyer_price_per_unit
  let fee = accepted_value * terms.fee_bps / 10000
  let coop = max(0, accepted_value - fee - farmers_cost)
  let paid_out = list.foldl(farmer_payouts, 0, fn(p, acc) { acc + p })
  Settlement {
    farmer_payouts,
    fee,
    coop,
    buyer: wallet_lovelace - paid_out - fee - coop,
  }
}

fn max(a: Int, b: Int) -> Int {
  if a > b {
    a
  } else {
    b
  }
}
