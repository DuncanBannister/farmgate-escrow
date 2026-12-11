// Turning what people type into chain values.
import { deserializeAddress } from "@meshsdk/core";

const keyHashOf = (address: string) => deserializeAddress(address).pubKeyHash;

/** A key hash from an address or a 56-character key hash. */
export function keyFrom(input: string): string {
  const s = input.trim();
  if (/^[0-9a-f]{56}$/i.test(s)) return s.toLowerCase();
  try {
    return keyHashOf(s);
  } catch {
    throw new Error(`Not an address or key hash: ${s.slice(0, 24)}…`);
  }
}

/** "12.5" → 12_500_000n (six decimals, as ADA and most stablecoins use). */
export function toBaseUnits(input: string): bigint {
  const s = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{0,6})?$/.test(s)) throw new Error(`Not an amount: ${input}`);
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole!) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
}

export const lines = (text: string) =>
  text
    .split(/[\n,]+/)
    .map((l) => l.trim())
    .filter(Boolean);

export const short = (s: string) => (s.length > 20 ? `${s.slice(0, 10)}…${s.slice(-6)}` : s);
