// Order terms and state, encoded exactly as the on-chain types in
// on-chain/lib/farmgate/types.ak. Field order matters: it is the on-chain
// data layout, and the order's fingerprint is a hash of it.
import {
  type Data,
  deserializeDatum,
  hexToString,
  mConStr0,
  mConStr1,
  mConStr2,
  resolveDataHash,
  stringToHex,
} from "@meshsdk/core";
import { addressToData } from "@contracts-library/meshjs";

/** A farmer on an order: their key hash (hex) and payout address (bech32). */
export interface Farmer {
  pkh: string;
  address: string;
}

/**
 * The currency an order is priced and paid in: ADA (both fields empty) or a
 * token such as a stablecoin (its policy id and hex asset name).
 */
export interface Currency {
  policy: string;
  name: string;
}

export const ADA: Currency = { policy: "", name: "" };

export const isAda = (c: Currency) => c.policy === "" && c.name === "";

/** Mesh's unit for a currency: "lovelace", or policy id + asset name. */
export const unitOf = (c: Currency) => (isAda(c) ? "lovelace" : c.policy + c.name);

/**
 * Everything agreed when an order opens. Prices are in the currency's
 * smallest unit (lovelace for ADA) per unit of produce.
 */
/**
 * Farmgate's own payment key on preprod. The contract refuses to open an order
 * whose platform fee isn't paid to this key at exactly PLATFORM_FEE_BPS.
 */
export const PLATFORM_FEE_PKH = "418e210838367f8aeeae293ece2eb58b477b8b2d6cc55e363fe0281c";
export const PLATFORM_FEE_BPS = 100;

export interface OrderTerms {
  seed: { txHash: string; outputIndex: number };
  product: string;
  unit: string;
  currency: Currency;
  buyer: string;
  buyerAddress: string;
  coopAddress: string;
  collector: string;
  arbiter: string;
  feeAddress: string;
  settingsPolicy: string;
  /** Hex-encoded asset name of the co-op's settings token. */
  settingsTokenName: string;
  buyerPricePerUnit: bigint;
  farmerPricePerUnit: bigint;
  maxUnits: bigint;
  /** 0–100. 0 means farmers are paid only at settlement. */
  advancePct: number;
  /** Platform fee in basis points (100 = 1%). */
  feeBps: number;
  /** POSIX time in milliseconds. */
  deadline: number;
  farmers: Farmer[];
}

/** One farmer's running total on an order. */
export interface Tally {
  collected: bigint;
  advanced: bigint;
}

export interface OrderState {
  termsHash: string;
  tallies: Tally[];
  totalCollected: bigint;
  receipts: bigint;
}

export type AdminAction =
  | { kind: "open" }
  | { kind: "settle"; acceptedUnits: bigint }
  | { kind: "refund" };

export function termsToData(t: OrderTerms): Data {
  return mConStr0([
    mConStr0([t.seed.txHash, BigInt(t.seed.outputIndex)]),
    stringToHex(t.product),
    stringToHex(t.unit),
    mConStr0([t.currency.policy, t.currency.name]),
    t.buyer,
    addressToData(t.buyerAddress),
    addressToData(t.coopAddress),
    t.collector,
    t.arbiter,
    addressToData(t.feeAddress),
    t.settingsPolicy,
    t.settingsTokenName,
    t.buyerPricePerUnit,
    t.farmerPricePerUnit,
    t.maxUnits,
    BigInt(t.advancePct),
    BigInt(t.feeBps),
    BigInt(t.deadline),
    t.farmers.map((f) => mConStr0([f.pkh, addressToData(f.address)])),
  ]);
}

/** The order's fingerprint: blake2b-256 of its terms, as the chain computes it. */
export function termsHash(t: OrderTerms): string {
  return resolveDataHash(termsToData(t));
}

export function initialState(t: OrderTerms): OrderState {
  return {
    termsHash: termsHash(t),
    tallies: t.farmers.map(() => ({ collected: 0n, advanced: 0n })),
    totalCollected: 0n,
    receipts: 0n,
  };
}

export function orderStateToData(s: OrderState): Data {
  return mConStr0([
    s.termsHash,
    s.tallies.map((tally) => mConStr0([tally.collected, tally.advanced])),
    s.totalCollected,
    s.receipts,
  ]);
}

type JsonData =
  | { constructor: number | bigint; fields: JsonData[] }
  | { int: number | bigint }
  | { bytes: string }
  | { list: JsonData[] };

const asInt = (d: JsonData): bigint => {
  if (!("int" in d)) throw new Error("Expected an integer in the order state");
  return BigInt(d.int);
};
const asBytes = (d: JsonData): string => {
  if (!("bytes" in d)) throw new Error("Expected bytes in the order state");
  return d.bytes;
};
const asFields = (d: JsonData): JsonData[] => {
  if (!("fields" in d)) throw new Error("Expected a constructor in the order state");
  return d.fields;
};
const asList = (d: JsonData): JsonData[] => {
  if (!("list" in d)) throw new Error("Expected a list in the order state");
  return d.list;
};

/** Read an order state back from its on-chain CBOR. */
export function orderStateFromPlutusData(cborHex: string): OrderState {
  return orderStateFromJson(deserializeDatum<JsonData>(cborHex));
}

/** Read an order state from Mesh's JSON form of on-chain data. */
export function orderStateFromJson(json: unknown): OrderState {
  const [hash, tallies, total, receipts] = asFields(json as JsonData);
  return {
    termsHash: asBytes(hash),
    tallies: asList(tallies).map((t) => {
      const [collected, advanced] = asFields(t);
      return { collected: asInt(collected), advanced: asInt(advanced) };
    }),
    totalCollected: asInt(total),
    receipts: asInt(receipts),
  };
}

export function adminActionToData(a: AdminAction): Data {
  switch (a.kind) {
    case "open":
      return mConStr0([]);
    case "settle":
      return mConStr1([a.acceptedUnits]);
    case "refund":
      return mConStr2([]);
  }
}

// ------------------------------------------------------------------ metadata

/**
 * Metadata label under which an order's terms are published when it opens,
 * so anyone can rebuild its scripts from the chain alone.
 */
export const TERMS_METADATA_LABEL = 7341;

const CHUNK = 64; // Cardano metadata strings are at most 64 bytes.

/** The terms as transaction metadata: hex-encoded JSON in 64-character pieces. */
export function termsToMetadata(t: OrderTerms): { v: number; terms: string[] } {
  const json = JSON.stringify(t, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  const hex = stringToHex(json);
  const terms: string[] = [];
  for (let i = 0; i < hex.length; i += CHUNK) terms.push(hex.slice(i, i + CHUNK));
  return { v: 1, terms };
}

export function termsFromMetadata(m: unknown): OrderTerms {
  const meta = m as { v?: unknown; terms?: unknown };
  if (meta?.v !== 1 || !Array.isArray(meta.terms)) {
    throw new Error("Not Farmgate order metadata (expected { v: 1, terms: [...] })");
  }
  const raw = JSON.parse(hexToString(meta.terms.join("")));
  return {
    ...raw,
    buyerPricePerUnit: BigInt(raw.buyerPricePerUnit),
    farmerPricePerUnit: BigInt(raw.farmerPricePerUnit),
    maxUnits: BigInt(raw.maxUnits),
  };
}
