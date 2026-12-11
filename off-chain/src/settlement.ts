// Off-chain copy of the settlement formula in on-chain/lib/farmgate/settlement.ak.
// It must agree with the chain to the lovelace: the chain checks that each
// party is paid at least what its own copy computes. Integer division rounds
// down, as on-chain.
import type { OrderState, OrderTerms, Tally } from "./terms.js";

export interface Settlement {
  farmerPayouts: bigint[];
  fee: bigint;
  coop: bigint;
  buyer: bigint;
}

const max = (a: bigint, b: bigint) => (a > b ? a : b);

/** The advance owed at the farm gate for `units` delivered. */
export function advanceFor(t: OrderTerms, units: bigint): bigint {
  return (units * t.farmerPricePerUnit * BigInt(t.advancePct)) / 100n;
}

/** Who gets what when an order settles with `acceptedUnits` accepted. */
export function settle(
  t: OrderTerms,
  s: OrderState,
  acceptedUnits: bigint,
  walletLovelace: bigint,
): Settlement {
  const total = s.totalCollected;
  const entitlement = (tally: Tally) =>
    total === 0n ? 0n : (acceptedUnits * tally.collected * t.farmerPricePerUnit) / total;
  const farmerPayouts = s.tallies.map((tally) => max(0n, entitlement(tally) - tally.advanced));
  const farmersCost = s.tallies.reduce(
    (acc, tally) => acc + max(tally.advanced, entitlement(tally)),
    0n,
  );
  const acceptedValue = acceptedUnits * t.buyerPricePerUnit;
  const fee = (acceptedValue * BigInt(t.feeBps)) / 10000n;
  const coop = max(0n, acceptedValue - fee - farmersCost);
  const paidOut = farmerPayouts.reduce((acc, p) => acc + p, 0n);
  return { farmerPayouts, fee, coop, buyer: walletLovelace - paidOut - fee - coop };
}
