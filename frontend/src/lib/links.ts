// Shareable links. The app has no server, so what one person hands to the
// next (an order proposal, a transaction to sign) travels inside the link:
// JSON, with bigints as strings, base64url-encoded into the address's #.
import type { Currency } from "farmgate-escrow-off-chain";

export function encode(value: unknown): string {
  const json = JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? { $big: v.toString() } : v));
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decode<T>(text: string): T {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  return JSON.parse(json, (_k, v) => (v && typeof v === "object" && "$big" in v ? BigInt(v.$big) : v)) as T;
}

export const linkTo = (route: string) => `${window.location.origin}${window.location.pathname}#/${route}`;

export interface Party {
  name: string;
  keyHash: string;
  address?: string;
}

/**
 * What a co-op proposes to a buyer: every term except the buyer's own
 * details and the UTxO the order is opened from, which the buyer supplies.
 */
export interface Proposal {
  v: 1;
  coopName: string;
  product: string;
  unit: string;
  currency: Currency;
  buyerPricePerUnit: bigint;
  farmerPricePerUnit: bigint;
  maxUnits: bigint;
  advancePct: number;
  feeBps: number;
  deadline: number;
  farmers: Array<Party & { address: string }>;
  collector: Party;
  arbiter: Party;
  coopAddress: string;
  feeAddress: string;
  settingsPolicy: string;
  settingsTokenName: string;
  /** The board members who approve this order's transactions. */
  approvers: Party[];
}
