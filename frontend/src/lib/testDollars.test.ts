import { pubKeyAddress, resolveNativeScriptHash, serializeAddressObj } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { formatAmount } from "./present";
import { TEST_DOLLAR, TEST_DOLLAR_GRANT, TEST_DOLLAR_SCRIPT, testDollarParts } from "./testDollars";

describe("test dollars (tUSD)", () => {
  it("are the token of an open minting policy, so anyone on a test network can mint them", () => {
    expect(TEST_DOLLAR.policy).toBe(resolveNativeScriptHash(TEST_DOLLAR_SCRIPT));
    expect(TEST_DOLLAR.policy).toBe("d441227553a0f1a965fee7d60a0f724b368dd1bddbc208730fccebcf");
    expect(Buffer.from(TEST_DOLLAR.name, "hex").toString()).toBe("tUSD");
  });
  it("are handed out 10,000 at a time", () => {
    expect(formatAmount(TEST_DOLLAR_GRANT, TEST_DOLLAR)).toMatch(/^10,000 /);
  });
  it("are minted straight to the wallet that asks", () => {
    const me = serializeAddressObj(pubKeyAddress("a1".repeat(28)), 0);
    const [minting, paid] = testDollarParts(me) as unknown as [
      { kind: string; policyId: string },
      { output: { address: string; amount: { multiasset: Record<string, Record<string, bigint>> } } },
    ];
    expect(minting.kind).toBe("mint");
    expect(minting.policyId).toBe(TEST_DOLLAR.policy);
    expect(paid.output.address).toBe(me);
    expect(BigInt(paid.output.amount.multiasset[TEST_DOLLAR.policy]![TEST_DOLLAR.name]!)).toBe(TEST_DOLLAR_GRANT);
  });
});
