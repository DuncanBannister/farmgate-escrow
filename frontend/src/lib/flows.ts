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

import { type Connected, type LoadedOrder, NETWORK_ID, buildTx, provider, signWith, submitAndWait } from "./chain";

/** A built transaction waiting for signatures. */
export interface Pending {
  title: string;
  tx: string;
  /** Whose signatures it needs: key hash → who that is. */
  required: Array<{ keyHash: string; label: string }>;
}

export type Log = (line: string) => void;

const tenMinutes = () => Date.now() + 10 * 60_000;

/** Sign with the connected wallet and submit: for steps only it must sign. */
async function signAndSubmit(me: Connected, tx: string, log: Log): Promise<string> {
  const signed = await signWith(me, tx);
  return submitAndWait(signed, log);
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
  log: Log,
): Promise<Pending> {
  const scripts = orderScripts(terms, NETWORK_ID);
  let refs: ScriptRefs = {};
  const [first, second] = deployOrderScriptsParts(scripts, me.address);
  log("Publishing the order's scripts (1 of 2)");
  let hash = await signAndSubmit(me, await buildTx(me, first!, [seed]), log);
  refs = scriptRefsOf(await provider.fetchUTxOs(hash));
  log("Publishing the order's scripts (2 of 2)");
  hash = await signAndSubmit(me, await buildTx(me, [...second!, ...registerAdminParts(scripts, refs)], [seed]), log);
  refs = { ...refs, ...scriptRefsOf(await provider.fetchUTxOs(hash)) };
  log("Building the Open transaction");
  const parts = openOrderParts({
    terms,
    seedUtxo: seed,
    settingsUtxo,
    boardSigners: boardSigners.map((b) => b.keyHash),
    validUntil: tenMinutes(),
    refs,
    networkId: NETWORK_ID,
  });
  return {
    title: "Open the order",
    tx: await buildTx(me, parts),
    required: dedupe([{ keyHash: terms.buyer, label: "Buyer" }, ...boardSigners]),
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
  if (!o.settingsUtxo) throw new Error("The co-op's settings could not be found.");
  return { live: o.live, settingsUtxo: o.settingsUtxo };
};

export async function prepareCollect(
  me: Connected,
  o: LoadedOrder,
  farmerIx: number,
  units: bigint,
  boardSigners: Array<{ keyHash: string; label: string }>,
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
    validUntil: tenMinutes(),
    refs: o.refs,
    networkId: NETWORK_ID,
  });
  return {
    title: `Record ${units} ${o.terms.unit} from farmer ${farmerIx + 1}`,
    tx: await buildTx(me, parts),
    required: dedupe([
      { keyHash: o.terms.farmers[farmerIx]!.pkh, label: `Farmer ${farmerIx + 1}` },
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
  return { title: `Settle on ${accepted} accepted`, tx: await buildTx(me, parts), required: dedupe(signers) };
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
  return { title: "Refund the buyer", tx: await buildTx(me, parts), required: dedupe(signers) };
}

/** One entry per key, joining the roles a key holds ("Buyer, Board 1"). */
function dedupe(list: Array<{ keyHash: string; label: string }>) {
  const byKey = new Map<string, string[]>();
  for (const { keyHash, label } of list) byKey.set(keyHash, [...(byKey.get(keyHash) ?? []), label]);
  return [...byKey].map(([keyHash, labels]) => ({ keyHash, label: labels.join(", ") }));
}
