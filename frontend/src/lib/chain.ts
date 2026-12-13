// The app's connection to Cardano: a provider through the local server's
// /chain route (Demeter, key added server-side), the connected CIP-30 wallet,
// and the order-level reads and builds the screens use.
import { accountProblem } from "./status";
import {
  BlockfrostProvider,
  BrowserWallet,
  type PartsInput,
  TxBuilder,
  type UTxO,
  deserializeAddress,
  deserializeDatum,
  signedKeyHashes,
} from "@meshsdk/core";
import {
  type OrderScripts,
  type OrderTerms,
  type ScriptRefs,
  TERMS_METADATA_LABEL,
  orderScripts,
  readOrder,
  scriptRefsOf,
  termsFromMetadata,
} from "farmgate-escrow-off-chain";

export const NETWORK = __CARDANO_NETWORK__ as "preprod" | "preview" | "mainnet";
export const NETWORK_ID: 0 | 1 = NETWORK === "mainnet" ? 1 : 0;
export const CHAIN_READY = __CHAIN_READY__;

export const provider = new BlockfrostProvider(`${window.location.origin}/chain`);

export const keyHashOf = (address: string) => deserializeAddress(address).pubKeyHash;

export const explorerTx = (hash: string) =>
  `https://${NETWORK === "mainnet" ? "" : `${NETWORK}.`}cardanoscan.io/transaction/${hash}`;

export interface Connected {
  name: string;
  wallet: BrowserWallet;
  address: string;
  keyHash: string;
}

export const installedWallets = () => BrowserWallet.getInstalledWallets();

export async function connect(name: string): Promise<Connected> {
  const wallet = await BrowserWallet.enable(name);
  const networkId = await wallet.getNetworkId();
  if (networkId !== NETWORK_ID) {
    throw new Error(`Your wallet is on the wrong network: set it to ${NETWORK}.`);
  }
  const address = await wallet.getChangeAddress();
  return { name, wallet, address, keyHash: keyHashOf(address) };
}

/**
 * Build a transaction paid for by the connected wallet. UTxOs holding a
 * reference script are never spent as coins, nor any in `exclude`.
 */
export async function buildTx(me: Connected, parts: PartsInput, exclude: UTxO[] = []): Promise<string> {
  const skip = new Set(exclude.map((u) => `${u.input.txHash}#${u.input.outputIndex}`));
  const utxos = (await provider.fetchAddressUTxOs(me.address)).filter(
    (u) => !u.output.scriptRef && !skip.has(`${u.input.txHash}#${u.input.outputIndex}`),
  );
  const builder = new TxBuilder({ network: NETWORK, provider });
  const { tx } = await builder.build(parts, { payer: { changeAddress: me.address, utxos } });
  return tx;
}

/** The address of the account the wallet is on right now, or "" if it won't say. */
export const currentAddress = (me: Connected) => me.wallet.getChangeAddress().catch(() => "");

/**
 * Add the connected wallet's signature to a (possibly partly signed)
 * transaction. Refuses if Lace has moved to another account since the app
 * connected, so a signature never comes from the wrong person.
 */
export async function signWith(me: Connected, tx: string): Promise<string> {
  const problem = accountProblem(me.address, await currentAddress(me));
  if (problem) throw new Error(problem);
  return me.wallet.signTx(tx, true);
}

export const signersOf = (tx: string) => signedKeyHashes(tx);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Submit, then wait until the transaction's outputs can be read. */
export async function submitAndWait(tx: string, onWait?: (s: string) => void): Promise<string> {
  const hash = await provider.submitTx(tx);
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    onWait?.(`Waiting for ${hash.slice(0, 10)}… to reach a block`);
    try {
      if ((await provider.fetchUTxOs(hash)).length > 0) return hash;
    } catch {
      // not indexed yet
    }
    await sleep(5000);
  }
  throw new Error(`Transaction ${hash} was not seen on chain within 5 minutes`);
}

export interface LoadedOrder {
  openTx: string;
  terms: OrderTerms;
  scripts: OrderScripts;
  refs: ScriptRefs;
  settingsUtxo: UTxO | undefined;
  live: Awaited<ReturnType<typeof readOrder>>;
}

/** Everything about an order, found from the transaction that opened it. */
export async function loadOrder(openTx: string): Promise<LoadedOrder> {
  const meta = (await provider.get(`txs/${openTx}/metadata`)) as Array<{ label: string; json_metadata: unknown }>;
  const entry = meta.find((m) => m.label === String(TERMS_METADATA_LABEL));
  if (!entry) throw new Error("That transaction did not open a Farmgate order.");
  const terms = termsFromMetadata(entry.json_metadata);
  const scripts = orderScripts(terms, NETWORK_ID);
  const [refUtxos, live, settingsUtxo] = await Promise.all([
    provider.fetchAddressUTxOs(terms.buyerAddress),
    readOrder(provider, scripts, terms.currency),
    findSettings(terms.settingsPolicy, terms.settingsTokenName),
  ]);
  return { openTx, terms, scripts, refs: scriptRefsOf(refUtxos), settingsUtxo, live };
}

export interface OrderRef {
  openTx: string;
  terms: OrderTerms;
}

/**
 * Every Farmgate order on the network, newest first: each Open transaction
 * carries its terms under one metadata label, so the chain itself is the
 * index. Lets any browser find a person's orders from their wallet alone.
 */
export async function allOrders(pages = 3): Promise<OrderRef[]> {
  const out: OrderRef[] = [];
  for (let page = 1; page <= pages; page++) {
    let rows: Array<{ tx_hash: string; json_metadata: unknown }>;
    try {
      rows = (await provider.get(`metadata/txs/labels/${TERMS_METADATA_LABEL}?order=desc&page=${page}`)) as typeof rows;
    } catch (e) {
      // No order yet under the label is a 404; anything else on the first
      // page means the chain could not be read, which callers should say.
      if (page === 1 && !isNotFound(e)) throw e;
      break;
    }
    for (const r of rows) {
      try {
        out.push({ openTx: r.tx_hash, terms: termsFromMetadata(r.json_metadata) });
      } catch {
        // not ours, or malformed: skip
      }
    }
    if (rows.length < 100) break;
  }
  return out;
}

/** Whether a provider error is a plain "not found". */
export function isNotFound(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String(e);
  return /"status":\s*404/.test(text);
}

/** Whether a transaction has reached the chain. */
export async function txOnChain(hash: string): Promise<boolean> {
  try {
    await provider.get(`txs/${hash}`);
    return true;
  } catch (e) {
    if (isNotFound(e)) return false;
    throw e;
  }
}

/** Whether an order is still open (its wallet UTxO exists). */
export async function isOpen(terms: OrderTerms): Promise<boolean> {
  return (await readOrder(provider, orderScripts(terms, NETWORK_ID), terms.currency)) !== undefined;
}

/** Whether every input a transaction spends still exists: false once it is out of date. */
export async function inputsUnspent(inputs: Array<{ txHash: string; outputIndex: number }>): Promise<boolean> {
  for (const i of inputs) {
    const utxos = await provider.fetchUTxOs(i.txHash, i.outputIndex).catch(() => []);
    if (utxos.length === 0) return false;
    const spent = (await provider.get(`txs/${i.txHash}/utxos`).catch(() => null)) as {
      outputs?: Array<{ output_index: number; consumed_by_tx?: string | null }>;
    } | null;
    const out = spent?.outputs?.find((o) => o.output_index === i.outputIndex);
    if (out?.consumed_by_tx) return false;
  }
  return true;
}

/** The transaction that opened an order: the one that minted its token. */
export async function findOpenTx(scripts: OrderScripts): Promise<string | undefined> {
  try {
    const history = (await provider.get(`assets/${scripts.walletHash}${scripts.walletTokenName}/history`)) as Array<{
      tx_hash: string;
      action: string;
    }>;
    return history.find((h) => h.action === "minted")?.tx_hash;
  } catch {
    return undefined;
  }
}

/** The co-op's settings UTxO: the one holding its settings token. */
export async function findSettings(policy: string, tokenName: string): Promise<UTxO | undefined> {
  const unit = policy + tokenName;
  const holders = (await provider.fetchAssetAddresses(unit)) as Array<{ address: string }>;
  if (holders.length === 0) return undefined;
  const utxos = await provider.fetchAddressUTxOs(holders[0]!.address, unit);
  return utxos[0];
}

/** The co-op board as its settings record it: members' key hashes and threshold. */
export async function readBoard(
  policy: string,
  tokenName: string,
): Promise<{ members: string[]; threshold: number } | undefined> {
  const utxo = await findSettings(policy, tokenName);
  if (!utxo?.output.plutusData) return undefined;
  try {
    type C = { fields: Array<C & { list?: Array<{ bytes: string }>; int?: number }> };
    const datum = deserializeDatum<C>(utxo.output.plutusData);
    const current = datum.fields[0]!;
    return {
      members: current.fields[0]!.list!.map((b) => b.bytes),
      threshold: Number(current.fields[1]!.int),
    };
  } catch {
    return undefined;
  }
}
