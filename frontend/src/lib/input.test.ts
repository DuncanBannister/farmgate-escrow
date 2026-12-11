import { describe, expect, it } from "vitest";

import { lines, toBaseUnits } from "./input";

describe("toBaseUnits", () => {
  it("reads whole and decimal amounts in six-decimal units", () => {
    expect(toBaseUnits("10")).toBe(10_000_000n);
    expect(toBaseUnits("1,920.5")).toBe(1_920_500_000n);
  });
  it("refuses more than six decimals or text", () => {
    expect(() => toBaseUnits("1.0000001")).toThrow();
    expect(() => toBaseUnits("ten")).toThrow();
  });
});

describe("lines", () => {
  it("splits on new lines and commas, dropping blanks", () => {
    expect(lines("a\n\n b ,c")).toEqual(["a", "b", "c"]);
  });
});
