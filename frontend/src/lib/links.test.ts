import { describe, expect, it } from "vitest";

import { decode, encode } from "./links";

describe("links", () => {
  it("round-trips bigints and text through a URL-safe string", () => {
    const value = { price: 10_000_000_000_000n, name: "Café Ñandú", list: [1n, 2n] };
    const text = encode(value);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decode(text)).toEqual(value);
  });
});
