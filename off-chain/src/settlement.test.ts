import { describe, expect, it } from "vitest";

import { advanceFor, settle } from "./settlement.js";
import { farmer, farmerA, farmerB, state, terms } from "./test-fixture.js";

// The same five worked examples as on-chain/lib/farmgate/settlement.test.ak.
// Off-chain and on-chain must agree to the lovelace, or settlement fails.
describe("settle (mirror of the on-chain formula)", () => {
  it("full acceptance with a 60% advance", () => {
    const t = terms(60, [farmer(farmerA)]);
    const s = state([{ collected: 1000n, advanced: 4_800_000_000n }]);
    expect(settle(t, s, 1000n, 5_201_500_000n)).toEqual({
      farmerPayouts: [3_200_000_000n],
      fee: 100_000_000n,
      coop: 1_900_000_000n,
      buyer: 1_500_000n,
    });
  });

  it("everything rejected: farmers keep their advances, buyer gets the rest", () => {
    const t = terms(60, [farmer(farmerA)]);
    const s = state([{ collected: 1000n, advanced: 4_800_000_000n }]);
    expect(settle(t, s, 0n, 5_201_500_000n)).toEqual({
      farmerPayouts: [0n],
      fee: 0n,
      coop: 0n,
      buyer: 5_201_500_000n,
    });
  });

  it("shortfall: 300 of 1000 accepted", () => {
    const t = terms(60, [farmer(farmerA)]);
    const s = state([{ collected: 1000n, advanced: 4_800_000_000n }]);
    expect(settle(t, s, 300n, 5_201_500_000n)).toEqual({
      farmerPayouts: [0n],
      fee: 30_000_000n,
      coop: 0n,
      buyer: 5_171_500_000n,
    });
  });

  it("zero advance: farmers paid in full at settlement", () => {
    const t = terms(0, [farmer(farmerA)]);
    const s = state([{ collected: 1000n, advanced: 0n }]);
    expect(settle(t, s, 1000n, 10_001_500_000n)).toEqual({
      farmerPayouts: [8_000_000_000n],
      fee: 100_000_000n,
      coop: 1_900_000_000n,
      buyer: 1_500_000n,
    });
  });

  it("two farmers share acceptance pro rata", () => {
    const t = terms(50, [farmer(farmerA), farmer(farmerB)]);
    const s = state([
      { collected: 600n, advanced: 2_400_000_000n },
      { collected: 400n, advanced: 1_600_000_000n },
    ]);
    expect(settle(t, s, 500n, 6_001_500_000n)).toEqual({
      farmerPayouts: [0n, 0n],
      fee: 50_000_000n,
      coop: 950_000_000n,
      buyer: 5_001_500_000n,
    });
  });

  it("advanceFor rounds down like the chain", () => {
    const t = { ...terms(33, [farmer(farmerA)]), farmerPricePerUnit: 8_000_000n };
    expect(advanceFor(t, 7n)).toBe(18_480_000n);
  });
});
