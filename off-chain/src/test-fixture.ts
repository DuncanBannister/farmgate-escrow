// The same order the on-chain tests use (on-chain/lib/farmgate/settlement.test.ak),
// so the off-chain code can be checked against the chain's own answers.
import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";

import { ADA, PLATFORM_FEE_PKH, type Farmer, type OrderState, type OrderTerms, type Tally } from "./terms.js";

export const buyerPkh = "b0".repeat(28);
export const coopPkh = "c0".repeat(28);
export const feePkh = PLATFORM_FEE_PKH;
export const farmerA = "a1".repeat(28);
export const farmerB = "a2".repeat(28);

export const enterpriseAddress = (pkh: string): string =>
  serializeAddressObj(pubKeyAddress(pkh), 0);

export const farmer = (pkh: string): Farmer => ({ pkh, address: enterpriseAddress(pkh) });

export function termsWith(
  advancePct: number,
  farmerPricePerUnit: bigint,
  farmers: Farmer[],
): OrderTerms {
  return {
    seed: { txHash: "5eed", outputIndex: 0 },
    product: "produce",
    unit: "kg",
    currency: ADA,
    buyer: buyerPkh,
    buyerAddress: enterpriseAddress(buyerPkh),
    coopAddress: enterpriseAddress(coopPkh),
    collector: coopPkh,
    arbiter: feePkh,
    feeAddress: enterpriseAddress(feePkh),
    settingsPolicy: "5e771465",
    settingsTokenName: "73657474696e6773", // "settings"
    buyerPricePerUnit: 10_000_000n,
    farmerPricePerUnit,
    maxUnits: 1000n,
    advancePct,
    feeBps: 100,
    deadline: 1_800_000_000_000,
    farmers,
  };
}

export const terms = (advancePct: number, farmers: Farmer[]): OrderTerms =>
  termsWith(advancePct, 8_000_000n, farmers);

export function state(tallies: Tally[]): OrderState {
  return {
    termsHash: "",
    tallies,
    totalCollected: tallies.reduce((acc, t) => acc + t.collected, 0n),
    receipts: BigInt(tallies.length),
  };
}
