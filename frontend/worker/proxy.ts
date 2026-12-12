// The /chain proxy used by the deployed site. It forwards the browser's
// Blockfrost-style requests to Demeter with the API key added, the same way
// the Vite dev server does (see vite.config.ts). Only the requests the app
// makes are let through, so the key cannot be used for anything else.

export interface ChainEnv {
  DEMETER_API_KEY?: string;
  DEMETER_ENDPOINT?: string;
  CARDANO_NETWORK?: string;
}

const HASH = "[0-9a-f]{64}"; // transaction hash
const SCRIPT = "[0-9a-f]{56}"; // script hash
const UNIT = "[0-9a-f]{56,120}"; // policy id + asset name
const ADDRESS = "addr(?:_test)?1[02-9ac-hj-np-z]{20,200}"; // bech32 payment address

// The reads the app and Mesh's BlockfrostProvider make, under /api/v0.
const GET_ROUTES: RegExp[] = [
  `addresses/${ADDRESS}/utxos`,
  `addresses/${ADDRESS}/utxos/${UNIT}`,
  `txs/${HASH}`,
  `txs/${HASH}/utxos`,
  `txs/${HASH}/metadata`,
  `assets/${UNIT}/addresses`,
  `assets/${UNIT}/history`,
  `metadata/txs/labels/[0-9]{1,20}`,
  `scripts/${SCRIPT}`,
  `scripts/${SCRIPT}/cbor`,
  `scripts/${SCRIPT}/json`,
  `blocks/latest`,
  `epochs/(?:latest|[0-9]{1,6})/parameters`,
].map((p) => new RegExp(`^${p}$`));

// Writes: submitting a signed transaction, and script cost evaluation.
// Limits are in bytes. A transaction is at most 16 KiB on chain.
const POST_ROUTES: Record<string, { contentType: string; maxBytes: number }> = {
  "tx/submit": { contentType: "application/cbor", maxBytes: 32 * 1024 },
  "utils/txs/evaluate/utxos": { contentType: "application/json", maxBytes: 512 * 1024 },
};

const QUERY_KEYS = new Set(["page", "order", "count"]);
const QUERY_VALUE = /^(?:[0-9]{1,6}|asc|desc)$/;

export type Decision =
  | { ok: true; path: string; search: string; post?: { contentType: string; maxBytes: number } }
  | { ok: false; status: number; message: string };

/**
 * Whether a request to /chain/... is one the app makes. `pathname` is the
 * part after /chain/; leading or doubled slashes are tolerated, since Mesh
 * sends some paths with a leading slash.
 */
export function allow(method: string, pathname: string, search: string): Decision {
  const path = pathname.replace(/\/{2,}/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  const params = new URLSearchParams(search);
  for (const [key, value] of params) {
    if (!QUERY_KEYS.has(key) || !QUERY_VALUE.test(value)) {
      return { ok: false, status: 404, message: "Not found" };
    }
  }
  const query = params.toString();
  const searchOut = query ? `?${query}` : "";

  if (method === "GET" || method === "HEAD") {
    if (GET_ROUTES.some((r) => r.test(path))) return { ok: true, path, search: searchOut };
    return { ok: false, status: 404, message: "Not found" };
  }
  if (method === "POST") {
    const post = POST_ROUTES[path];
    if (post && searchOut === "") return { ok: true, path, search: "", post };
    return { ok: false, status: 404, message: "Not found" };
  }
  return { ok: false, status: 404, message: "Not found" };
}

/** Demeter's base URL for the configured network, without a trailing slash. */
export function upstreamBase(env: ChainEnv): string {
  const endpoint = (env.DEMETER_ENDPOINT ?? "").trim().replace(/\/+$/, "");
  if (endpoint) return endpoint;
  const network = (env.CARDANO_NETWORK ?? "preprod").trim();
  return `https://${(env.DEMETER_API_KEY ?? "").trim()}.cardano-${network}.blockfrost-m1.demeter.run`;
}

const text = (status: number, message: string) =>
  new Response(JSON.stringify({ status_code: status, message }), {
    status,
    headers: { "content-type": "application/json" },
  });

/** Read a request body, refusing it once it passes `maxBytes`. */
async function readCapped(request: Request, maxBytes: number): Promise<ArrayBuffer | undefined> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return undefined;
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out.buffer;
}

/** Handle a request whose path starts with /chain. */
export async function handleChain(request: Request, env: ChainEnv, fetcher: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  const decision = allow(request.method, url.pathname.replace(/^\/chain/, ""), url.search);
  if (!decision.ok) return text(decision.status, decision.message);
  if (!(env.DEMETER_API_KEY ?? "").trim()) return text(503, "The chain connection is not configured");

  const headers = new Headers({ "dmtr-api-key": env.DEMETER_API_KEY!.trim(), accept: "application/json" });
  let body: ArrayBuffer | undefined;
  if (decision.post) {
    body = await readCapped(request, decision.post.maxBytes);
    if (body === undefined) return text(413, "Request body too large");
    headers.set("content-type", decision.post.contentType);
  }

  const upstream = await fetcher(`${upstreamBase(env)}/api/v0/${decision.path}${decision.search}`, {
    method: request.method,
    headers,
    body,
  });
  // Pass the answer through, without upstream cookies or caching headers.
  const out = new Headers();
  const type = upstream.headers.get("content-type");
  if (type) out.set("content-type", type);
  out.set("cache-control", "no-store");
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
