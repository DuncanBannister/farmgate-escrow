import { describe, expect, it } from "vitest";

import { orderScripts } from "./scripts.js";
import { farmer, farmerA, terms } from "./test-fixture.js";

describe("order script derivation", () => {
  const t = terms(60, [farmer(farmerA)]);

  it("is deterministic", () => {
    expect(orderScripts(t, 0)).toEqual(orderScripts(t, 0));
  });

  it("gives each order its own wallet", () => {
    const other = { ...t, seed: { txHash: "beef", outputIndex: 1 } };
    expect(orderScripts(other, 0).walletHash).not.toBe(orderScripts(t, 0).walletHash);
  });

  it("explains how to fix a missing blueprint", () => {
    expect(() => orderScripts(t, 0, null)).toThrow(/just build/);
  });
});
