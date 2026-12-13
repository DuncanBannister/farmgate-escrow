// What each button does: build the transaction, say whose signatures it
// needs, and hand it to the signing panel. Steps only the connected wallet
// must sign (publishing scripts, funding) are signed and submitted directly.
import type { UTxO } from "@meshsdk/core";
import {
  type OrderTerms,
  SETTINGS_TOKEN_NAME,
  type ScriptRefs,
  collectParts,
  deployOrderScriptsParts,
  fundOrderParts,
  launchCoopParts,
  openOrderParts,
  orderScripts,
  refundParts,
  registerAdminParts,
  scriptRefsOf,
  settleParts,
} from "farmgate-escrow-off-chain";

import { type Connected, type LoadedOrder, NETWORK, NETWORK_ID, buildTx, provider, signWith, submitAndWait } from "./chain";
import { untilFound } from "./retry";
import { testDollarParts } from "./testDollars";

/** A built transaction waiting for signatures. */
export interface Pending {
  title: string;
  /** What signing it approves, in plain words, one point per line. */
  summary: string[];
  tx: string;
  /** Whose signatures it needs: key hash → who that is. */
  required: Array<{ keyHash: string; label: string }>;
  /** The order it belongs to, once that exists. */
  orderTx?: string;
  /** Set on an Open transaction: the order's title, to remember it by. */
  opens?: string;
  /** Farmers' names for the order, carried along so every signer sees them. */
  farmerNames?: string[];
  /** When it was prepared, and the time after which the chain refuses it. */
  createdAt: number;
  expiresAt: number;
  /** The order's UTxO it spends: once that is spent, this one is out of date. */
  spends?: { txHash: string; outputIndex: number };
}

export type Log = (line: string) => void;

/**
 * How long an approval that several people sign stays valid: long enough to
 * pass round a board, short enough that a stale one is not left lying about.
 */
export const APPROVAL_WINDOW_MS = 12 * 3_600_000;
const approvalDeadline = (orderDeadline?: number) =>
  Math.min(Date.now() + APPROVAL_WINDOW_MS, orderDeadline !== undefined ? orderDeadline - 60_000 : Infinity);

/** Sign with the connected wallet and submit: for steps only it must sign. */
/**
 * The outputs of a transaction that just landed, once every server behind the
 * chain API has seen it, and once the wallet's change from it is visible, so
 * the next transaction is built from up-to-date coins.
 */
async function readBack(hash: string, log: Log, me?: Connected) {
  log("Waiting for Cardano to show the published rules");
  const utxos = await untilFound(() => provider.fetchUTxOs(hash));
  if (me) {
    await untilFound(async () =>
      (await provider.fetchAddressUTxOs(me.address)).some((u) => u.input.txHash === hash) ? [true] : [],
    );
  }
  return utxos;
}

async function signAndSubmit(me: Connected, tx: string, log: Log): Promise<string> {
  const signed = await signWith(me, tx);
  return submitAndWait(signed, log);
}

// ------------------------------------------------------------ test dollars

/** Mint 10,000 test dollars (tUSD) to the connected wallet. Test networks only. */
export async function getTestDollars(me: Connected, log: Log): Promise<string> {
  if (NETWORK === "mainnet") throw new Error("Test dollars exist only on test networks.");
  log("Minting 10,000 test dollars to your wallet");
  return signAndSubmit(me, await buildTx(me, testDollarParts(me.address)), log);
}

// ------------------------------------------------------------------ co-op

export interface CoopSetup {
  board: string[];
  threshold: number;
}

/** Launch the co-op's settings: the board's key hashes and its threshold. */
export async function launchCoop(me: Connected, setup: CoopSetup, log: Log) {
  const seed = (await provider.fetchAddressUTxOs(me.address)).find((u) => !u.output.scriptRef);
  if (!seed) throw new Error("Your wallet has no funds to launch with.");
  const launch = launchCoopParts({
    seed,
    board: setup.board,
    threshold: setup.threshold,
    applyAuth: { kind: "key", hash: me.keyHash },
    networkId: NETWORK_ID,
  });
  log("Launching the co-op's settings");
  const txHash = await signAndSubmit(me, await buildTx(me, launch.parts), log);
  return { settingsPolicy: launch.settingsPolicy, settingsTokenName: SETTINGS_TOKEN_NAME, txHash };
}

// ------------------------------------------------------------------- open

/**
 * Publish the order's scripts (two transactions the buyer signs), then build
 * the Open transaction, which the buyer and the board sign.
 */
export async function prepareOpen(
  me: Connected,
  terms: OrderTerms,
  seed: UTxO,
  settingsUtxo: UTxO,
  boardSigners: Array<{ keyHash: string; label: string }>,
  summary: string[],
  log: Log,
): Promise<Pending> {
  const scripts = orderScripts(terms, NETWORK_ID);
  let refs: ScriptRefs = {};
  const [first, second] = deployOrderScriptsParts(scripts, me.address);
  log("Publishing the order's scripts (1 of 2)");
  let hash = await signAndSubmit(me, await buildTx(me, first!, [seed]), log);
  refs = scriptRefsOf(await readBack(hash, log, me));
  log("Publishing the order's scripts (2 of 2)");
  hash = await signAndSubmit(me, await buildTx(me, [...second!, ...registerAdminParts(scripts, refs)], [seed]), log);
  refs = { ...refs, ...scriptRefsOf(await readBack(hash, log, me)) };
  log("Building the Open transaction");
  const parts = openOrderParts({
    terms,
    seedUtxo: seed,
    settingsUtxo,
    boardSigners: boardSigners.map((b) => b.keyHash),
    validUntil: approvalDeadline(terms.deadline),
    refs,
    networkId: NETWORK_ID,
  });
  return {
    title: "Open the order",
    summary,
    createdAt: Date.now(),
    expiresAt: approvalDeadline(terms.deadline),
    spends: seed.input,
    tx: await buildTx(me, parts),
    required: dedupe([{ keyHash: terms.buyer, label: "Buyer" }, ...boardSigners]),
    opens: `${terms.product}, ${terms.maxUnits} × ${terms.unit}`,
  };
}

export async function fund(me: Connected, o: LoadedOrder, amount: bigint, log: Log) {
  const parts = fundOrderParts({
    terms: o.terms,
    walletUtxo: o.live!.utxo,
    state: o.live!.state,
    amount,
    networkId: NETWORK_ID,
  });
  log("Depositing into the order");
  return signAndSubmit(me, await buildTx(me, parts), log);
}

// ----------------------------------------------------------- collect etc.

const need = (o: LoadedOrder) => {
  if (!o.live) throw new Error("This order is closed.");
  if (!o.settingsUtxo) throw new Error("The co-op's board could not be found on Cardano. Try again in a minute.");
  return { live: o.live, settingsUtxo: o.settingsUtxo };
};

export async function prepareCollect(
  me: Connected,
  o: LoadedOrder,
  farmerIx: number,
  units: bigint,
  boardSigners: Array<{ keyHash: string; label: string }>,
  farmerName: string,
  advanceLine: string,
): Promise<Pending> {
  const { live, settingsUtxo } = need(o);
  if (me.address !== o.terms.coopAddress) {
    throw new Error("Collections are paid for from the co-op's address. Connect the co-op's wallet.");
  }
  const parts = collectParts({
    terms: o.terms,
    walletUtxo: live.utxo,
    state: live.state,
    settingsUtxo,
    farmerIx,
    units,
    boardSigners: boardSigners.map((b) => b.keyHash),
    validFrom: Date.now() - 60_000,
    validUntil: approvalDeadline(o.terms.deadline),
    refs: o.refs,
    networkId: NETWORK_ID,
  });
  return {
    title: `Farm-gate receipt: ${units} × ${o.terms.unit}`,
    createdAt: Date.now(),
    expiresAt: approvalDeadline(o.terms.deadline),
    spends: o.live!.utxo.input,
    summary: [
      `${farmerName} delivered ${units} × ${o.terms.unit} of ${o.terms.product}.`,
      advanceLine,
    ],
    orderTx: o.openTx,
    tx: await buildTx(me, parts),
    required: dedupe([
      { keyHash: o.terms.farmers[farmerIx]!.pkh, label: farmerName },
      { keyHash: o.terms.collector, label: "Collector" },
      ...boardSigners,
    ]),
  };
}

export async function prepareSettle(
  me: Connected,
  o: LoadedOrder,
  accepted: bigint,
  signers: Array<{ keyHash: string; label: string }>,
  summary: string[],
): Promise<Pending> {
  const { live, settingsUtxo } = need(o);
  const parts = settleParts({
    terms: o.terms,
    walletUtxo: live.utxo,
    state: live.state,
    acceptedUnits: accepted,
    signers: signers.map((s) => s.keyHash),
    settingsUtxo,
    refs: o.refs,
    networkId: NETWORK_ID,
  });
  return {
    title: "Settle the order",
    createdAt: Date.now(),
    expiresAt: approvalDeadline(),
    spends: o.live!.utxo.input,
    summary,
    orderTx: o.openTx,
    tx: await buildTx(me, parts),
    required: dedupe(signers),
  };
}

export async function prepareRefund(
  me: Connected,
  o: LoadedOrder,
  signers: Array<{ keyHash: string; label: string }>,
): Promise<Pending> {
  const { live, settingsUtxo } = need(o);
  const afterDeadline = Date.now() > o.terms.deadline;
  const parts = refundParts({
    terms: o.terms,
    walletUtxo: live.utxo,
    signers: signers.map((s) => s.keyHash),
    settingsUtxo,
    validFrom: afterDeadline ? o.terms.deadline + 1 : undefined,
    refs: o.refs,
    networkId: NETWORK_ID,
  });
  return {
    title: "Cancel the order and refund the buyer",
    createdAt: Date.now(),
    expiresAt: approvalDeadline(),
    spends: o.live!.utxo.input,
    summary: [`Everything held for this order goes back to the buyer.`],
    orderTx: o.openTx,
    tx: await buildTx(me, parts),
    required: dedupe(signers),
  };
}

/** One entry per key, joining the roles a key holds ("Buyer, Board 1"). */
function dedupe(list: Array<{ keyHash: string; label: string }>) {
  const byKey = new Map<string, string[]>();
  for (const { keyHash, label } of list) byKey.set(keyHash, [...(byKey.get(keyHash) ?? []), label]);
  return [...byKey].map(([keyHash, labels]) => ({ keyHash, label: labels.join(", ") }));
}
