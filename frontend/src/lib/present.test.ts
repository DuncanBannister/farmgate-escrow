import { describe, expect, it } from "vitest";
import { ADA, type OrderState, type OrderTerms } from "farmgate-escrow-off-chain";

import {
  formatAdvanceTradeoff,
  formatAmount,
  orderSummary,
  settlementPreviewRows,
} from "./present";

const pkh = (b: string) => b.repeat(28);
const addr = (b: string) => `addr_test_${b}`;

function terms(advancePct: number, currency = ADA): OrderTerms {
  return {
    seed: { txHash: "00".repeat(32), outputIndex: 0 },
    product: "green coffee",
    unit: "60 kg bag",
    currency,
    buyer: pkh("b0"),
    buyerAddress: addr("buyer"),
    coopAddress: addr("coop"),
    collector: pkh("c0"),
    arbiter: pkh("a1"),
    feeAddress: addr("fee"),
    settingsPolicy: pkh("5e"),
    settingsTokenName: "73657474696e6773",
    buyerPricePerUnit: 10_000_000n,
    farmerPricePerUnit: 8_000_000n,
    maxUnits: 1000n,
    advancePct,
    feeBps: 100,
    deadline: Date.UTC(2026, 11, 13, 18),
    farmers: [
      { pkh: pkh("f1"), address: addr("farmerA") },
      { pkh: pkh("f2"), address: addr("farmerB") },
    ],
  };
}

const tusd = { policy: "0d".repeat(28), name: "74555344" };

describe("formatAmount", () => {
  it("shows lovelace as ADA with thousands separators", () => {
    expect(formatAmount(4_000_000_000n, ADA)).toBe("4,000 ADA");
    expect(formatAmount(5_171_500_000n, ADA)).toBe("5,171.5 ADA");
  });
  it("names a token by its asset name, six decimals", () => {
    expect(formatAmount(1_920_000_000n, tusd)).toBe("1,920 tUSD");
  });
});

describe("formatAdvanceTradeoff", () => {
  it("states the advance per unit and the buyer's most at risk", () => {
    expect(formatAdvanceTradeoff(terms(50))).toBe(
      "Farmers receive 4 ADA per unit at collection. Buyer pre-finance at risk: up to 4,000 ADA.",
    );
  });
  it("at 0% says farmers are paid at settlement and nothing is at risk", () => {
    expect(formatAdvanceTradeoff(terms(0))).toBe(
      "Farmers are paid in full at settlement. Buyer pre-finance at risk: none.",
    );
  });
});

describe("orderSummary", () => {
  it("reads as one plain sentence before any hashes", () => {
    expect(orderSummary(terms(50, tusd))).toBe(
      "green coffee, up to 1,000 × 60 kg bag. Buyer pays 10 tUSD per unit, farmers get 8 tUSD per unit, 50% advanced at collection. Deadline 13 Dec 2026, 18:00 UTC.",
    );
  });
});

describe("settlementPreviewRows", () => {
  it("matches the agreed worked example at 60% (everyone, to the lovelace)", () => {
    const t = { ...terms(60), farmers: [terms(60).farmers[0]!] };
    const state: OrderState = {
      termsHash: "",
      tallies: [{ collected: 1000n, advanced: 4_800_000_000n }],
      totalCollected: 1000n,
      receipts: 1n,
    };
    const rows = settlementPreviewRows(t, state, 1000n, 5_201_500_000n);
    expect(rows.map((r) => [r.party, r.amount])).toEqual([
      ["Farmer 1", 3_200_000_000n],
      ["Platform fee", 100_000_000n],
      ["Co-op", 1_900_000_000n],
      ["Buyer refund", 1_500_000n],
    ]);
  });
});
