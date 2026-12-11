// Reading an order from the chain: its wallet UTxO and its current state.
import { type IFetcher, type UTxO, deserializeDatum, resolveDataHash, resolveScriptHash } from "@meshsdk/core";

import type { OrderScripts } from "./scripts.js";
import { ADA, type Currency, type OrderState, orderStateFromJson, unitOf } from "./terms.js";

/**
 * The UTxO with its datum hash recomputed from its inline datum. Some indexer
 * adapters fill in a datum hash that does not match the datum they return,
 * which transaction builders then reject; for an inline datum the bytes are
 * what count.
 */
const withSettledDatumHash = (u: UTxO): UTxO =>
  u.output.plutusData
    ? { ...u, output: { ...u.output, dataHash: resolveDataHash(u.output.plutusData, "CBOR") } }
    : u;

/** The order's wallet UTxO (the one holding its token), if it is still open. */
export async function findWalletUtxo(
  provider: IFetcher,
  scripts: OrderScripts,
): Promise<UTxO | undefined> {
  const unit = scripts.walletHash + scripts.walletTokenName;
  const utxos = await provider.fetchAddressUTxOs(scripts.walletAddress);
  const found = utxos.find((u) => u.output.amount.some((a) => a.unit === unit && a.quantity === "1"));
  return found && withSettledDatumHash(found);
}

type MapEntry = { k: { bytes: string }; v: unknown };

/** The order's state as recorded in its wallet datum. */
export function orderStateOf(utxo: UTxO, scripts: OrderScripts): OrderState {
  if (!utxo.output.plutusData) throw new Error("The order's wallet has no inline datum");
  const datum = deserializeDatum<{ fields: Array<{ map: MapEntry[] }> }>(utxo.output.plutusData);
  const rulesHash = resolveScriptHash(scripts.orderRules.code, scripts.orderRules.version);
  const entry = datum.fields[0]?.map.find((e) => e.k.bytes === rulesHash);
  if (!entry) throw new Error("The wallet does not carry this order's rules");
  return orderStateFromJson(entry.v);
}

/**
 * The order's wallet, state, and how much of the order's currency it holds
 * (`amount`; equal to `lovelace` for an ADA order).
 */
export async function readOrder(
  provider: IFetcher,
  scripts: OrderScripts,
  currency: Currency = ADA,
): Promise<{ utxo: UTxO; state: OrderState; lovelace: bigint; amount: bigint } | undefined> {
  const utxo = await findWalletUtxo(provider, scripts);
  if (!utxo) return undefined;
  const quantity = (unit: string) =>
    BigInt(utxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");
  const state = orderStateOf(utxo, scripts);
  return { utxo, state, lovelace: quantity("lovelace"), amount: quantity(unitOf(currency)) };
}
