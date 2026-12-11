// The app's connection to Cardano: a provider through the local server's
// /chain route (Demeter, key added server-side), the connected CIP-30 wallet,
// and the order-level reads and builds the screens use.
import {
  BlockfrostProvider,
  BrowserWallet,
  type PartsInput,
  TxBuilder,
  type UTxO,
  deserializeAddress,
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

/** Add the connected wallet's signature to a (possibly partly signed) transaction. */
export const signWith = (me: Connected, tx: string) => me.wallet.signTx(tx, true);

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

/** The co-op's settings UTxO: the one holding its settings token. */
export async function findSettings(policy: string, tokenName: string): Promise<UTxO | undefined> {
  const unit = policy + tokenName;
  const holders = (await provider.fetchAssetAddresses(unit)) as Array<{ address: string }>;
  if (holders.length === 0) return undefined;
  const utxos = await provider.fetchAddressUTxOs(holders[0]!.address, unit);
  return utxos[0];
}
