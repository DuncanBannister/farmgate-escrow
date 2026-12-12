// Passing an approval between the people who sign it: sign with the
// connected wallet, keep it in this browser's list, and submit it once every
// signature is in. Also finds farmers' names for an order, which live only
// off-chain.
import { resolveTxHash } from "@meshsdk/core";
import type { OrderTerms } from "farmgate-escrow-off-chain";

import { type Connected, inputsUnspent, signWith, signersOf, submitAndWait, txOnChain } from "./chain";
import { opensProposal } from "./draft";
import type { Log, Pending } from "./flows";
import { type Proposal, decode, encode } from "./links";
import type { Role } from "./orders";
import { type ApprovalState, approvalState } from "./status";
import { farmerNamesFor, keepInInbox, loadInbox, loadProposals, rememberOrder } from "./store";

export type Kept = Pending & { submitted?: string };

export const approveRoute = (p: Pending) => `approve/${encode(p)}`;

/** Submit a fully signed approval, and remember what it did. */
export async function submitApproval(p: Pending, tx: string, log: Log): Promise<string> {
  const hash = await submitAndWait(tx, log);
  keepInInbox({ ...p, tx, submitted: hash });
  if (p.opens) rememberOrder({ openTx: hash, title: p.opens, farmerNames: p.farmerNames });
  return hash;
}

/**
 * Start an approval someone just prepared. If the connected wallet is the
 * only signer, sign and submit straight away; otherwise sign if it is one of
 * the signers, keep it, and return it for sharing.
 */
export async function startApproval(
  me: Connected,
  p: Pending,
  log: Log,
): Promise<{ submitted: string } | { pending: Pending }> {
  const mine = p.required.some((r) => r.keyHash === me.keyHash);
  if (mine && p.required.every((r) => r.keyHash === me.keyHash)) {
    log("Waiting for your wallet");
    const signed = await signWith(me, p.tx);
    return { submitted: await submitApproval(p, signed, log) };
  }
  let tx = p.tx;
  if (mine) {
    log("Waiting for your wallet");
    tx = await signWith(me, p.tx);
  }
  const next = { ...p, tx };
  keepInInbox(next);
  return { pending: next };
}

/** Where an approval stands now, checking the chain where it can. */
export async function checkApproval(
  p: Kept,
  me: string,
): Promise<{ state: ApprovalState; signed: string[]; checked: boolean }> {
  const signed = await signersOf(p.tx).catch(() => [] as string[]);
  if (p.submitted) return { state: approvalState(p, signed, me, Date.now()), signed, checked: true };
  try {
    const hash = resolveTxHash(p.tx);
    if (await txOnChain(hash)) {
      // Someone else submitted it: note that here too.
      const done = { ...p, submitted: hash };
      keepInInbox(done);
      if (p.opens) rememberOrder({ openTx: hash, title: p.opens, farmerNames: p.farmerNames });
      return { state: { kind: "submitted", hash }, signed, checked: true };
    }
    const unspent = p.spends ? await inputsUnspent([p.spends]) : true;
    return { state: approvalState(p, signed, me, Date.now(), unspent), signed, checked: true };
  } catch {
    // The chain could not be read: judge by the clock and the signatures alone.
    return { state: approvalState(p, signed, me, Date.now()), signed, checked: false };
  }
}

/** Whether an approval belongs on a role's page: a farmer sees only receipts they sign. */
export function relevantTo(p: Pending, role: Role | undefined, me: string): boolean {
  const mine = p.required.find((r) => r.keyHash === me);
  if (role === "farmer") return !!mine && p.orderTx !== undefined && !p.opens && p.title.startsWith("Farm-gate");
  if (role === "buyer") return !!p.opens || p.required.some((r) => /\bBuyer\b/.test(r.label));
  return true;
}

/** Approvals in this browser, newest first, optionally for one order or one role. */
export function inboxList(orderTx?: string, role?: Role, me = ""): Kept[] {
  return Object.values(loadInbox())
    .filter((p) => orderTx === undefined || p.orderTx === orderTx)
    .filter((p) => relevantTo(p, role, me))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** The farmers' names for an order, from anything this browser kept. */
export function namesFor(openTx: string, t: OrderTerms): string[] {
  const saved = farmerNamesFor(openTx);
  if (saved?.length) return saved;
  for (const p of Object.values(loadInbox())) {
    if (p.farmerNames?.length && (p.submitted === openTx || p.orderTx === openTx)) return p.farmerNames;
  }
  for (const code of Object.keys(loadProposals())) {
    try {
      const prop = decode<Proposal>(code);
      if (opensProposal(t, prop)) return prop.farmers.map((f) => f.name);
    } catch {
      // not readable: skip
    }
  }
  return [];
}
