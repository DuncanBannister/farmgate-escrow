import { describe, expect, it, vi } from "vitest";

import { allow, handleChain, upstreamBase } from "./proxy";

const HASH = "a".repeat(64);
const SCRIPT = "b".repeat(56);
const UNIT = "c".repeat(56) + "0001";
const ADDR = "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3jcu5d8ps7zex2k2xt3uqxgjqnnj83ws8lhrn648jjxtwq2ytjqp";

describe("allow", () => {
  it.each([
    [`addresses/${ADDR}/utxos`, "?page=1"],
    [`/addresses/${ADDR}/utxos/${UNIT}`, "?page=2"],
    [`txs/${HASH}`, ""],
    [`/txs/${HASH}/utxos`, ""],
    [`txs/${HASH}/metadata`, ""],
    [`assets/${UNIT}/addresses`, "?page=1"],
    [`assets/${UNIT}/history`, ""],
    [`metadata/txs/labels/674`, "?order=desc&page=3"],
    [`scripts/${SCRIPT}`, ""],
    [`scripts/${SCRIPT}/cbor`, ""],
    [`scripts/${SCRIPT}/json`, ""],
    ["blocks/latest", ""],
    ["epochs/latest/parameters", ""],
    ["/epochs/331/parameters", ""],
  ])("lets GET %s through", (path, search) => {
    const d = allow("GET", `/${path}`, search);
    expect(d.ok).toBe(true);
  });

  it.each([
    "accounts/stake_test1abc",
    "genesis",
    "health",
    `assets/${UNIT}`,
    "network",
    "pools",
    `addresses/${ADDR}`,
    `addresses/${ADDR}/transactions`,
    `txs/${HASH}/redeemers`,
    "txs/not-a-hash",
    `txs/${HASH}/../../accounts/x`,
    "blocks/abc",
    "tx/submit",
    "",
  ])("refuses GET %s", (path) => {
    const d = allow("GET", `/${path}`, "");
    expect(d).toMatchObject({ ok: false, status: 404 });
  });

  it("refuses unknown or malformed query parameters", () => {
    expect(allow("GET", "/blocks/latest", "?project_id=x").ok).toBe(false);
    expect(allow("GET", `/txs/${HASH}/utxos`, "?page=../x").ok).toBe(false);
  });

  it("lets the two writes through with their content types", () => {
    expect(allow("POST", "/tx/submit", "")).toMatchObject({ ok: true, post: { contentType: "application/cbor" } });
    expect(allow("POST", "/utils/txs/evaluate/utxos", "")).toMatchObject({
      ok: true,
      post: { contentType: "application/json" },
    });
  });

  it("refuses other writes and methods", () => {
    expect(allow("POST", "/utils/txs/evaluate", "").ok).toBe(false);
    expect(allow("POST", "/blocks/latest", "").ok).toBe(false);
    expect(allow("PUT", "/tx/submit", "").ok).toBe(false);
    expect(allow("DELETE", `/txs/${HASH}`, "").ok).toBe(false);
    expect(allow("POST", "/tx/submit", "?page=1").ok).toBe(false);
  });
});

describe("upstreamBase", () => {
  it("prefers the endpoint, trimming a trailing slash", () => {
    expect(upstreamBase({ DEMETER_API_KEY: "k", DEMETER_ENDPOINT: "https://p.example/" })).toBe("https://p.example");
  });
  it("falls back to the key-in-hostname form", () => {
    expect(upstreamBase({ DEMETER_API_KEY: "k", CARDANO_NETWORK: "preprod" })).toBe(
      "https://k.cardano-preprod.blockfrost-m1.demeter.run",
    );
  });
});

describe("handleChain", () => {
  const env = { DEMETER_API_KEY: "secret", DEMETER_ENDPOINT: "https://p.example", CARDANO_NETWORK: "preprod" };

  it("forwards an allowed read with the key header and the /api/v0 prefix", async () => {
    const fetcher = vi.fn(async () => new Response('{"epoch":331}', { headers: { "content-type": "application/json" } }));
    const res = await handleChain(new Request("https://site.example/chain/blocks/latest"), env, fetcher as typeof fetch);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ epoch: 331 });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://p.example/api/v0/blocks/latest");
    expect(new Headers(init.headers).get("dmtr-api-key")).toBe("secret");
  });

  it("does not call upstream for a refused path", async () => {
    const fetcher = vi.fn();
    const res = await handleChain(new Request("https://site.example/chain/accounts/x"), env, fetcher as typeof fetch);
    expect(res.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("refuses an oversized submit", async () => {
    const fetcher = vi.fn();
    const req = new Request("https://site.example/chain/tx/submit", {
      method: "POST",
      body: new Uint8Array(40 * 1024),
      headers: { "content-type": "application/cbor" },
    });
    const res = await handleChain(req, env, fetcher as typeof fetch);
    expect(res.status).toBe(413);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("forwards a submit body as CBOR", async () => {
    const fetcher = vi.fn(async () => new Response('"hash"', { headers: { "content-type": "application/json" } }));
    const req = new Request("https://site.example/chain/tx/submit", { method: "POST", body: new Uint8Array([1, 2, 3]) });
    const res = await handleChain(req, env, fetcher as typeof fetch);
    expect(res.status).toBe(200);
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get("content-type")).toBe("application/cbor");
    expect(new Uint8Array(init.body as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("says the connection is not configured when the key is missing", async () => {
    const res = await handleChain(new Request("https://site.example/chain/blocks/latest"), {}, vi.fn() as typeof fetch);
    expect(res.status).toBe(503);
  });
});
