// Helpers for the devnet end-to-end tests, adapted from ContractsLibrary's
// own MeshJS e2e suite (offchain/meshjs/e2e/src/devnet.ts).
import {
  type IEvaluator,
  type IFetcher,
  MeshWallet,
  type PartsInput,
  TxBuilder,
  type UTxO,
  YaciProvider,
  customNetwork,
  deserializeAddress,
  pubKeyAddress,
  serializeAddressObj,
} from "@meshsdk/core";
import { OfflineEvaluatorScalus } from "@meshsdk/core-cst";

export const STORE_URL = process.env.INDEXER_URL || "http://localhost:8080/api/v1/";
export const ADMIN_URL = process.env.YACI_ADMIN_URL || "http://localhost:10000";
export const NETWORK_ID = 0 as const;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function devnetReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${STORE_URL}blocks/latest`, { signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

let costModels: Promise<[number[], number[], number[]]> | null = null;
function fetchCostModels(): Promise<[number[], number[], number[]]> {
  costModels ??= (async () => {
    const data = (await (await fetch(`${STORE_URL}epochs/latest/parameters`)).json()) as {
      cost_models_raw?: { PlutusV1: number[]; PlutusV2: number[]; PlutusV3: number[] };
      cost_models?: Record<string, Record<string, number>>;
    };
    const raw = data.cost_models_raw;
    if (raw?.PlutusV1 && raw.PlutusV2 && raw.PlutusV3) return [raw.PlutusV1, raw.PlutusV2, raw.PlutusV3];
    const m = data.cost_models!;
    const toList = (x: Record<string, number>) =>
      Object.entries(x).sort(([a], [b]) => Number(a) - Number(b)).map(([, v]) => v);
    return [toList(m.PlutusV1!), toList(m.PlutusV2!), toList(m.PlutusV3!)];
  })();
  return costModels;
}

async function chainTip(): Promise<{ slot: number; time: number }> {
  const b = (await (await fetch(`${STORE_URL}blocks/latest`)).json()) as { slot: number; time: number };
  return { slot: b.slot, time: b.time };
}

export async function chainNowMs(): Promise<number> {
  return (await chainTip()).time * 1000;
}

async function slotConfig() {
  const tip = await chainTip();
  return { zeroTime: tip.time * 1000 - tip.slot * 1000, zeroSlot: 0, slotLength: 1000 };
}

class DevnetEvaluator implements IEvaluator {
  private inner?: Promise<OfflineEvaluatorScalus>;
  constructor(private readonly fetcher: IFetcher) {}
  evaluateTx(tx: string, additionalUtxos?: UTxO[], additionalTxs?: string[]) {
    this.inner ??= (async () =>
      new OfflineEvaluatorScalus(this.fetcher, "testnet", await slotConfig(), await fetchCostModels()))();
    return this.inner.then((e) => e.evaluateTx(tx, additionalUtxos, additionalTxs));
  }
}

export function makeProvider(): YaciProvider {
  const provider = new YaciProvider(STORE_URL, ADMIN_URL);
  const patch = provider as unknown as Record<string, unknown>;
  patch.fetchCostModels = fetchCostModels;
  patch.submitTx = async (txHex: string) => {
    const res = await fetch(`${STORE_URL}tx/submit`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: txHex,
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`submitTx rejected: HTTP ${res.status}: ${body}`);
    try {
      return JSON.parse(body) as string;
    } catch {
      return body;
    }
  };
  return provider;
}

export interface Account {
  wallet: MeshWallet;
  address: string;
  keyHash: string;
  enterpriseAddress: string;
}

export async function fundedAccount(provider: YaciProvider, ada = [10_000, 10_000]): Promise<Account> {
  const wallet = new MeshWallet({
    networkId: NETWORK_ID,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: MeshWallet.brew() as string[] },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  for (const amount of ada) {
    for (let attempt = 1; ; attempt++) {
      try {
        await provider.addressTopup(address, String(amount));
        break;
      } catch (err) {
        if (attempt >= 5) throw err;
        await sleep(1500 * attempt);
      }
    }
  }
  const deadline = Date.now() + 60_000;
  while ((await provider.fetchAddressUTxOs(address)).length < ada.length) {
    if (Date.now() > deadline) throw new Error(`${address} was never funded`);
    await sleep(1000);
  }
  const { pubKeyHash } = deserializeAddress(address);
  return {
    wallet,
    address,
    keyHash: pubKeyHash,
    enterpriseAddress: serializeAddressObj(pubKeyAddress(pubKeyHash), NETWORK_ID),
  };
}

export async function waitForTx(provider: YaciProvider, txHash: string): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not indexed yet
    }
    await sleep(1500);
  }
  throw new Error(`tx ${txHash} not on-chain within 90s`);
}

/** The payer's UTxOs straight from the indexer (no wallet cache), less `exclude`. */
async function freshUtxos(provider: YaciProvider, payer: Account, exclude: UTxO[] = []): Promise<UTxO[]> {
  const skip = new Set(exclude.map((u) => `${u.input.txHash}#${u.input.outputIndex}`));
  return (await provider.fetchAddressUTxOs(payer.address)).filter(
    (u) => !skip.has(`${u.input.txHash}#${u.input.outputIndex}`) && !u.output.scriptRef,
  );
}

export async function build(
  provider: YaciProvider,
  payer: Account,
  parts: PartsInput,
  exclude: UTxO[] = [],
): Promise<string> {
  const slots = await slotConfig();
  const builder = new TxBuilder({
    network: customNetwork({
      networkId: NETWORK_ID,
      systemStart: slots.zeroTime,
      slotLengthMs: slots.slotLength,
      epochLength: 432000,
    }),
    provider,
    evaluator: new DevnetEvaluator(provider),
  } as ConstructorParameters<typeof TxBuilder>[0]);
  const { tx } = await builder.build(parts, {
    // Never spend a published reference script, or a UTxO reserved for later.
    payer: { changeAddress: payer.address, utxos: await freshUtxos(provider, payer, exclude) },
  });
  return tx;
}

/** Every signer adds their witness, then the last one submits. */
export async function signAllAndSubmit(
  provider: YaciProvider,
  tx: string,
  signers: Account[],
): Promise<string> {
  let signed = tx;
  for (const s of signers) signed = await s.wallet.signTx(signed, true);
  const hash = await provider.submitTx(signed);
  await waitForTx(provider, hash);
  return hash;
}

export async function lovelaceAt(provider: YaciProvider, address: string): Promise<bigint> {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos.reduce(
    (acc, u) => acc + BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"),
    0n,
  );
}

/** How much of `unit` (a policy id + asset name, or "lovelace") an address holds. */
export async function amountAt(provider: YaciProvider, address: string, unit: string): Promise<bigint> {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos.reduce(
    (sum, u) => sum + BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0"),
    0n,
  );
}
