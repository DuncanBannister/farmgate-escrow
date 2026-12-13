import { describe, expect, it } from "vitest";

import { accountProblem, approvalState, plainError, priceProblem, stateLine, timeLeft } from "./status";
import { farmerLabel, joinNames } from "./present";

const me = "aa".repeat(28);
const board = "bb".repeat(28);
const p = (expiresAt = 10_000, submitted?: string) => ({
  required: [
    { keyHash: me, label: "Ana" },
    { keyHash: board, label: "Board member 1" },
  ],
  expiresAt,
  submitted,
});

describe("approvalState", () => {
  it("asks for my signature first, naming who comes after", () => {
    const s = approvalState(p(), [], me, 0);
    expect(s).toEqual({ kind: "needs-you", others: ["Board member 1"] });
    expect(stateLine(s)).toBe("Needs your signature, then Board member 1");
  });
  it("waits for others once I have signed, and is ready when all have", () => {
    expect(approvalState(p(), [me], me, 0)).toEqual({ kind: "waiting", on: ["Board member 1"] });
    expect(approvalState(p(), [me, board], me, 0)).toEqual({ kind: "ready" });
  });
  it("is out of date when what it spends is gone, before checking the clock", () => {
    expect(approvalState(p(5), [], me, 10, false)).toEqual({ kind: "stale" });
    expect(approvalState(p(5), [], me, 10)).toEqual({ kind: "expired" });
  });
  it("is done once submitted, whatever else", () => {
    expect(approvalState(p(5, "ff"), [], me, 10, false)).toEqual({ kind: "submitted", hash: "ff" });
  });
});

describe("timeLeft", () => {
  it("reads in hours, minutes or days", () => {
    expect(timeLeft(5 * 3_600_000 + 10, 0)).toBe("expires in 5 hours");
    expect(timeLeft(40 * 60_000, 0)).toBe("expires in 40 minutes");
    expect(timeLeft(30_000, 0)).toBe("expires in under a minute");
    expect(timeLeft(3 * 86_400_000, 0)).toBe("expires in 3 days");
    expect(timeLeft(0, 1)).toBe("expired");
  });
});

describe("priceProblem", () => {
  it("accepts a farmer price that leaves room for the 1% fee", () => {
    expect(priceProblem(10_000_000n, 8_000_000n, 100)).toBeNull();
    expect(priceProblem(10_000_000n, 9_900_000n, 100)).toBeNull();
  });
  it("refuses one that does not", () => {
    expect(priceProblem(10_000_000n, 9_900_001n, 100)).toMatch(/must fit inside the buyer price/);
    expect(priceProblem(0n, 0n, 100)).toMatch(/more than zero/);
  });
});

describe("plainError", () => {
  it("says a declined signature sent nothing", () => {
    expect(plainError({ code: 2, info: "User declined to sign" })).toBe(
      "You closed the wallet without signing. Nothing was sent.",
    );
  });
  it("turns provider errors into plain words", () => {
    expect(plainError(JSON.stringify({ status: 403, data: {} }))).toMatch(/access key/);
    expect(plainError(JSON.stringify({ code: "ERR_NETWORK", message: "Network Error" }))).toMatch(/Could not reach/);
    expect(plainError(new Error("The co-op's settings could not be found."))).toBe(
      "The co-op's settings could not be found.",
    );
  });
});

describe("names", () => {
  it("falls back to numbered farmers and joins lists as people write them", () => {
    expect(farmerLabel(["Ana", " "], 1)).toBe("Farmer 2");
    expect(farmerLabel(undefined, 0)).toBe("Farmer 1");
    expect(joinNames(["Ana", "Ben", "Chi"])).toBe("Ana, Ben and Chi");
    expect(joinNames(["Ana"])).toBe("Ana");
  });
});

describe("accountProblem", () => {
  const a = "addr_test1qaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa111111";
  const b = "addr_test1qbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb222222";
  it("is quiet while Lace is on the connected account", () => {
    expect(accountProblem(a, a)).toBeUndefined();
  });
  it("says to change account when Lace has moved to another one", () => {
    expect(accountProblem(a, b)).toMatch(/Lace is now on another account \(addr_test1…222222\)/);
    expect(accountProblem(a, b)).toMatch(/Change account/);
  });
  it("can't tell when the wallet won't say", () => {
    expect(accountProblem(a, "")).toBeUndefined();
  });
});
