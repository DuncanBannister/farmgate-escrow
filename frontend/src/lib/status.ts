// Where an approval stands, how long it has left, and errors in plain words.
// Pure functions: no chain or wallet calls.
import { short } from "./input";
import { joinNames } from "./present";

export interface Signer {
  keyHash: string;
  label: string;
}

export type ApprovalState =
  | { kind: "submitted"; hash: string }
  | { kind: "stale" }
  | { kind: "expired" }
  | { kind: "ready" }
  | { kind: "needs-you"; others: string[] }
  | { kind: "waiting"; on: string[] };

export const missingSigners = (required: Signer[], signed: string[]) =>
  required.filter((r) => !signed.includes(r.keyHash));

/**
 * `unspent` is whether what the approval spends still exists: false once
 * something else changed the order first, undefined while not yet known.
 */
export function approvalState(
  p: { required: Signer[]; expiresAt: number; submitted?: string },
  signed: string[],
  me: string,
  now: number,
  unspent?: boolean,
): ApprovalState {
  if (p.submitted) return { kind: "submitted", hash: p.submitted };
  if (unspent === false) return { kind: "stale" };
  if (now >= p.expiresAt) return { kind: "expired" };
  const missing = missingSigners(p.required, signed);
  if (missing.length === 0) return { kind: "ready" };
  if (missing.some((m) => m.keyHash === me)) {
    return { kind: "needs-you", others: missing.filter((m) => m.keyHash !== me).map((m) => m.label) };
  }
  return { kind: "waiting", on: missing.map((m) => m.label) };
}

/** The short line shown beside an approval in a list. */
export function stateLine(s: ApprovalState): string {
  switch (s.kind) {
    case "submitted":
      return "Done: on Cardano";
    case "stale":
      return "Out of date: the order changed after this was prepared";
    case "expired":
      return "Expired before everyone signed";
    case "ready":
      return "Everyone has signed: ready to submit";
    case "needs-you":
      return s.others.length ? `Needs your signature, then ${joinNames(s.others)}` : "Needs your signature";
    case "waiting":
      return `Waiting for ${joinNames(s.on)}`;
  }
}

/** "expires in 5 hours", "expires in 40 minutes", "expired". */
export function timeLeft(expiresAt: number, now: number): string {
  const ms = expiresAt - now;
  if (ms <= 0) return "expired";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "expires in under a minute";
  if (minutes < 60) return `expires in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `expires in ${hours} hour${hours === 1 ? "" : "s"}`;
  return `expires in ${Math.floor(hours / 24)} days`;
}

/**
 * The farmer price plus the platform fee must fit inside the buyer price, so
 * the co-op's margin is never negative. Returns what is wrong, or null.
 */
export function priceProblem(buyerPerUnit: bigint, farmerPerUnit: bigint, feeBps: number): string | null {
  if (buyerPerUnit <= 0n) return "The buyer price must be more than zero.";
  if (farmerPerUnit <= 0n) return "The farmer price must be more than zero.";
  if (farmerPerUnit * 10_000n + buyerPerUnit * BigInt(feeBps) > buyerPerUnit * 10_000n) {
    return `The farmer price plus the ${feeBps / 100}% platform fee must fit inside the buyer price. Lower the farmer price or raise the buyer price.`;
  }
  return null;
}

/** Any error from the wallet, the chain or our own checks, in plain words. */
export function plainError(e: unknown): string {
  if (e instanceof Error) return fromText(e.message);
  if (typeof e === "string") return fromText(e);
  if (e && typeof e === "object") {
    const o = e as { info?: unknown; message?: unknown; code?: unknown };
    // CIP-30 wallets reject with { code, info }; code 2 or -3 is "declined".
    if (o.code === 2 || o.code === -3 || /declin|reject|cancel/i.test(String(o.info ?? o.message ?? ""))) {
      return "You closed the wallet without signing. Nothing was sent.";
    }
    if (o.info || o.message) return fromText(String(o.info ?? o.message));
  }
  return "Something went wrong. Try again, and if it keeps happening reload the page.";
}

function fromText(text: string): string {
  if (/declin|user rejected|cancel/i.test(text)) return "You closed the wallet without signing. Nothing was sent.";
  if (text.trim().startsWith("{")) {
    try {
      const j = JSON.parse(text) as { status?: number; data?: unknown; code?: string; message?: string };
      if (j.status === 401 || j.status === 403) {
        return "Cardano refused the app's access key. Check the Demeter API key in .env at the project root.";
      }
      if (j.status === 404) return "Cardano has no record of that yet. If it was just sent, wait a minute and try again.";
      if (j.status && j.status >= 500) return "The Cardano service is having trouble. Wait a minute and try again.";
      if (j.status === 400 && j.data) {
        const msg = typeof j.data === "string" ? j.data : JSON.stringify(j.data);
        if (/BadInputs|ValueNotConserved|UTxO/i.test(msg)) {
          return "Cardano refused it: something it spends has changed. Prepare it again.";
        }
        if (/OutsideValidityInterval/i.test(msg)) return "Cardano refused it: its time window has passed. Prepare it again.";
        return `Cardano refused it: ${msg.slice(0, 240)}`;
      }
      if (j.code === "ERR_NETWORK" || j.message) return "Could not reach Cardano. Check your connection and try again.";
    } catch {
      // not JSON: fall through
    }
  }
  if (/network error|failed to fetch|ECONN|timeout/i.test(text)) {
    return "Could not reach Cardano. Check your connection and try again.";
  }
  if (/insufficient|not enough|UTxO Balance/i.test(text)) {
    return "Your wallet does not hold enough to pay for this, including the network fee. Add funds and try again.";
  }
  return text;
}

/**
 * Why the connected account can't sign: Lace has moved to another account
 * since the app connected. Undefined when it hasn't, or the wallet won't say.
 */
export function accountProblem(connected: string, current: string): string | undefined {
  if (!current || current === connected) return undefined;
  return `Lace is now on another account (${short(current)}). Click Change account at the top to use it, or switch Lace back to ${short(connected)}.`;
}
