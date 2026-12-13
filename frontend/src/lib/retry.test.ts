import { describe, expect, it } from "vitest";

import { untilFound } from "./retry";

const notFound = () => Object.assign(new Error("Not Found"), { status: 404 });

describe("untilFound", () => {
  it("asks again while the chain data isn't there yet, then returns it", async () => {
    let calls = 0;
    const read = async () => {
      calls++;
      if (calls < 3) throw notFound();
      return "utxos";
    };
    expect(await untilFound(read, { waitMs: 1, giveUpAfterMs: 1000 })).toBe("utxos");
    expect(calls).toBe(3);
  });
  it("treats an empty answer as not there yet", async () => {
    let calls = 0;
    const read = async () => (++calls < 2 ? [] : [1]);
    expect(await untilFound(read, { waitMs: 1, giveUpAfterMs: 1000 })).toEqual([1]);
  });
  it("gives up with the last error once time runs out", async () => {
    await expect(untilFound(async () => Promise.reject(notFound()), { waitMs: 1, giveUpAfterMs: 20 })).rejects.toThrow(
      /Not Found/,
    );
  });
});
