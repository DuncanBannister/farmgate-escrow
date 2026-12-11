import { describe, expect, it } from "vitest";

import {
  initialState,
  orderStateFromPlutusData,
  orderStateToData,
  termsFromMetadata,
  termsHash,
  termsToMetadata,
} from "./terms.js";
import { farmer, farmerA, farmerB, terms } from "./test-fixture.js";
import { serializeData } from "@meshsdk/core";

describe("order terms encoding", () => {
  it("fingerprint matches the one the chain computes", () => {
    // Pinned by `fixture_terms_hash` in on-chain/lib/farmgate/settlement.test.ak.
    expect(termsHash(terms(60, [farmer(farmerA)]))).toBe(
      "d5ef00c5af146ded834fd54abe8e6afe2be9809e26e00b500f64e30cc30e4d73",
    );
  });

  it("round-trips through transaction metadata", () => {
    const t = terms(30, [farmer(farmerA), farmer(farmerB)]);
    const m = termsToMetadata(t);
    for (const chunk of JSON.stringify(m).match(/"[^"]*"/g) ?? []) {
      expect(chunk.length - 2).toBeLessThanOrEqual(64);
    }
    expect(termsFromMetadata(JSON.parse(JSON.stringify(m)))).toEqual(t);
  });

  it("order state round-trips through on-chain data", () => {
    const t = terms(60, [farmer(farmerA), farmer(farmerB)]);
    const s = {
      ...initialState(t),
      tallies: [
        { collected: 100n, advanced: 480_000_000n },
        { collected: 0n, advanced: 0n },
      ],
      totalCollected: 100n,
      receipts: 1n,
    };
    expect(orderStateFromPlutusData(serializeData(orderStateToData(s)))).toEqual(s);
  });
});
