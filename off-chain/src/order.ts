// The transactions of an order's life: launch the co-op's settings, open,
// fund, collect, settle and refund. Each returns Mesh transaction parts for
// `TxBuilder.build(parts, { payer })`, built on ContractsLibrary's smart
// wallet parts. Every signer a function lists must sign the built transaction.
import {
  type Asset,
  type PartEntry,
  type PlutusScript,
  type PlutusScriptInput,
  type UTxO,
  certificate,
  guard,
  mConStr0,
  metadata,
  mint,
  withdrawal,
  output,
  referenceInput,
  resolveScriptHash,
  spend,
  validity,
} from "@meshsdk/core";
import {
  type Credential,
  type ScriptAuthorizer,
  authorizationParts,
  walletBurnRedeemer,
  walletCloseRedeemer,
  walletMintRedeemer,
  type WalletConfig,
  type WalletDatum,
  launchParts,
  walletConfigToData,
  walletDatumToData,
  walletDepositParts,
  walletSpendRedeemer,
} from "@contracts-library/meshjs";

import { type OrderScripts, coopSettingsScript, orderScripts } from "./scripts.js";
import { advanceFor, settle } from "./settlement.js";
import {
  type AdminAction,
  type OrderState,
  type OrderTerms,
  TERMS_METADATA_LABEL,
  adminActionToData,
  initialState,
  isAda,
  unitOf,
  orderStateToData,
  termsToMetadata,
} from "./terms.js";

const hashOf = (s: PlutusScript) => resolveScriptHash(s.code, s.version);

/** How much of the order's currency a UTxO holds. */
const amountIn = (utxo: UTxO, t: OrderTerms): bigint =>
  BigInt(utxo.output.amount.find((a) => a.unit === unitOf(t.currency))?.quantity ?? "0");

/** An output paying `amount` of the order's currency (plus minimum ADA for a token). */
const pay = (t: OrderTerms, address: string, amount: bigint) =>
  output({
    address,
    value: isAda(t.currency) ? { lovelace: amount } : { [unitOf(t.currency)]: amount },
  });

const signers = (keyHashes: string[]): PartEntry[] =>
  [...new Set(keyHashes)].map((keyHash) => guard.pubKey({ keyHash }));

/** The wallet datum of an order: its rules, its recipient list, its deposit rule. */
export function orderWalletDatum(scripts: OrderScripts, state: OrderState): WalletDatum {
  return {
    spenders: [
      { scriptHash: hashOf(scripts.orderRules), data: orderStateToData(state) },
      { scriptHash: hashOf(scripts.allowList), data: 0 },
    ],
    depositors: [{ scriptHash: hashOf(scripts.depositAllowList), data: 0 }],
  };
}

const adminCredential = (s: OrderScripts): Credential => ({
  kind: "script",
  hash: s.orderAdminHash,
});

const adminAuthorizer = (s: OrderScripts, action: AdminAction): ScriptAuthorizer => ({
  scriptCbor: s.orderAdmin.code,
  version: "V3",
  redeemer: adminActionToData(action),
});

const ruleScripts = (s: OrderScripts) => [s.orderRules, s.allowList, s.depositAllowList];

// ------------------------------------------------------- reference scripts

/**
 * Reference-script UTxOs by script hash. An order's five scripts together are
 * larger than one transaction may be (16 KB), so they are published once in
 * outputs of their own, and later transactions point at them.
 */
export type ScriptRefs = Record<string, UTxO>;

/** Use the published copy of `script` if there is one, else attach it. */
function source(script: PlutusScript, refs: ScriptRefs): PlutusScriptInput {
  const hash = hashOf(script);
  const ref = refs[hash];
  return ref ? { reference: ref, scriptHash: hash, version: "V3" } : script;
}

/**
 * Publish an order's scripts as reference scripts at `address` (the buyer's,
 * who can reclaim the ADA once the order is closed). Two transactions, as the
 * five scripts do not fit in one.
 */
export function deployOrderScriptsParts(s: OrderScripts, address: string): PartEntry[][] {
  const publish = (script: PlutusScript) => output({ address, value: {}, scriptRef: script });
  return [
    [publish(s.wallet), publish(s.orderAdmin)],
    [publish(s.orderRules), publish(s.allowList), publish(s.depositAllowList)],
  ];
}

/**
 * Register the order's admin script. The ledger will not let a script be
 * registered and used in the same transaction, so this happens before Open,
 * once the admin's reference script exists (send it with the second batch of
 * `deployOrderScriptsParts`).
 */
export function registerAdminParts(s: OrderScripts, refs: ScriptRefs): PartEntry[] {
  return [register(s.orderAdmin, refs)];
}

/** Index a transaction's reference-script outputs by script hash. */
export function scriptRefsOf(utxos: UTxO[]): ScriptRefs {
  const refs: ScriptRefs = {};
  for (const u of utxos) if (u.output.scriptHash) refs[u.output.scriptHash] = u;
  return refs;
}

const UNIT = mConStr0([]);

const register = (script: PlutusScript, refs: ScriptRefs) =>
  certificate.stakeRegistration({
    stake: { type: "SCRIPT", value: hashOf(script) },
    witness: { plutus: source(script, refs), redeemer: { data: UNIT } },
  });

const deregister = (script: PlutusScript, refs: ScriptRefs) =>
  certificate.stakeDeregistration({
    stake: { type: "SCRIPT", value: hashOf(script) },
    witness: { plutus: source(script, refs), redeemer: { data: UNIT } },
  });

const invoke = (script: PlutusScript, refs: ScriptRefs) =>
  withdrawal.plutus({ script: source(script, refs), redeemer: { data: UNIT }, amount: 0n });

/** The admin's approval, from its published copy when there is one. */
function adminApproval(s: OrderScripts, action: AdminAction, refs: ScriptRefs): PartEntry[] {
  const ref = refs[s.orderAdminHash];
  const authorizer: ScriptAuthorizer = ref
    ? { reference: ref, scriptHash: s.orderAdminHash, version: "V3", redeemer: adminActionToData(action) }
    : adminAuthorizer(s, action);
  return authorizationParts(adminCredential(s), authorizer);
}

// ------------------------------------------------------------------ co-op

/**
 * Launch the co-op's settings (from ContractsLibrary): the board's members
 * and how many must sign. `applyAuth` may change them later.
 */
export function launchCoopParts(p: {
  seed: UTxO;
  board: string[];
  threshold: number;
  applyAuth: Credential;
  networkId: 0 | 1;
}): { parts: PartEntry[]; settings: PlutusScript; settingsPolicy: string } {
  const settings = coopSettingsScript(p.seed.input, p.applyAuth);
  const config: WalletConfig = { members: p.board, threshold: p.threshold };
  return {
    settings,
    settingsPolicy: hashOf(settings),
    parts: launchParts({
      script: settings,
      seedUtxo: p.seed,
      datum: { current: walletConfigToData(config), next: null, nextApply: null },
      applyAuth: p.applyAuth,
      networkId: p.networkId,
      // A board list needs more than the library's 1.5 ADA default to sit at.
      minUtxoLovelace: 5_000_000n,
    }),
  };
}

// ------------------------------------------------------------------- open

/**
 * ADA the order's wallet starts with. The library's mint uses 1.5 ADA, but an
 * order's datum (one tally per farmer) needs more to meet the ledger minimum.
 * The buyer gets it back at settlement.
 */
export const WALLET_BASE_LOVELACE = 5_000_000n;

/**
 * Open an order. Signed by the buyer and the co-op board. `seedUtxo` must
 * be the one named in `t.seed` and belong to the payer.
 */
export function openOrderParts(p: {
  terms: OrderTerms;
  seedUtxo: UTxO;
  settingsUtxo: UTxO;
  boardSigners: string[];
  validUntil: number;
  refs: ScriptRefs;
  networkId: 0 | 1;
}): PartEntry[] {
  const s = orderScripts(p.terms, p.networkId);
  const datum = orderWalletDatum(s, initialState(p.terms));
  // The same steps as ContractsLibrary's `walletMintParts`, pointing at the
  // published scripts, and with a wallet output large enough for an order.
  return [
    adminApproval(s, { kind: "open" }, p.refs),
    ruleScripts(s).map((r) => register(r, p.refs)),
    mint.plutus({
      script: source(s.wallet, p.refs),
      redeemer: { data: (tx) => walletMintRedeemer(tx.output("wallet")) },
      assets: { [s.walletTokenName]: 1n },
    }),
    spend.pubKey({ utxo: p.seedUtxo }),
    output({
      label: "wallet",
      address: s.walletAddress,
      value: { lovelace: WALLET_BASE_LOVELACE, [s.walletHash + s.walletTokenName]: 1n },
      datum: { type: "inline", data: walletDatumToData(datum) },
    }),
    referenceInput({ utxo: p.settingsUtxo }),
    signers([p.terms.buyer, ...p.boardSigners]),
    validity({ until: p.validUntil }),
    metadata({ metadataLabel: TERMS_METADATA_LABEL, value: termsToMetadata(p.terms) }),
  ];
}

// ------------------------------------------------------------------- fund

/**
 * Deposit `amount` of the order's currency. Anyone may pay; the wallet
 * accepts only that currency.
 */
export function fundOrderParts(p: {
  terms: OrderTerms;
  walletUtxo: UTxO;
  state: OrderState;
  amount: bigint;
  networkId: 0 | 1;
}): PartEntry[] {
  const s = orderScripts(p.terms, p.networkId);
  return walletDepositParts({
    script: s.wallet,
    walletUtxo: p.walletUtxo,
    datum: orderWalletDatum(s, p.state),
    deposit: [{ unit: unitOf(p.terms.currency), quantity: p.amount.toString() }],
    depositorScripts: [s.depositAllowList],
  });
}

// ---------------------------------------------------------------- collect

/**
 * Record one delivery from farmer `farmerIx` and pay their advance, if the
 * order has one. Signed by that farmer, the collector and the board.
 */
export function collectParts(p: {
  terms: OrderTerms;
  walletUtxo: UTxO;
  state: OrderState;
  settingsUtxo: UTxO;
  farmerIx: number;
  units: bigint;
  boardSigners: string[];
  validFrom: number;
  validUntil: number;
  refs: ScriptRefs;
  networkId: 0 | 1;
}): PartEntry[] {
  const t = p.terms;
  const s = orderScripts(t, p.networkId);
  const farmer = t.farmers[p.farmerIx];
  if (!farmer) throw new Error(`There is no farmer number ${p.farmerIx} on this order`);
  const advance = advanceFor(t, p.units);
  const next: OrderState = {
    ...p.state,
    tallies: p.state.tallies.map((tally, i) =>
      i === p.farmerIx
        ? { collected: tally.collected + p.units, advanced: tally.advanced + advance }
        : tally,
    ),
    totalCollected: p.state.totalCollected + p.units,
    receipts: p.state.receipts + 1n,
  };
  const currencyUnit = unitOf(t.currency);
  const remaining: Asset[] = p.walletUtxo.output.amount.map((a) =>
    a.unit === currencyUnit ? { unit: a.unit, quantity: (BigInt(a.quantity) - advance).toString() } : a,
  );
  return [
    signers([farmer.pkh, t.collector, ...p.boardSigners]),
    [s.orderRules, s.allowList].map((r) => invoke(r, p.refs)),
    validity({ from: p.validFrom, until: p.validUntil }),
    spend.plutus({
      utxo: p.walletUtxo,
      script: source(s.wallet, p.refs),
      redeemer: { data: walletSpendRedeemer() },
    }),
    referenceInput({ utxo: p.settingsUtxo }),
    advance > 0n ? pay(t, farmer.address, advance) : [],
    output({
      address: p.walletUtxo.output.address,
      value: remaining,
      datum: { type: "inline", data: walletDatumToData(orderWalletDatum(s, next)) },
    }),
  ];
}

// ---------------------------------------------------------- settle, refund

/** ContractsLibrary's `walletCloseParts`, pointing at the published scripts. */
function closeOrderParts(
  t: OrderTerms,
  walletUtxo: UTxO,
  action: AdminAction,
  refs: ScriptRefs,
  networkId: 0 | 1,
): PartEntry[] {
  const s = orderScripts(t, networkId);
  return [
    adminApproval(s, action, refs),
    ruleScripts(s).map((r) => deregister(r, refs)),
    spend.plutus({
      utxo: walletUtxo,
      script: source(s.wallet, refs),
      redeemer: { data: walletCloseRedeemer() },
    }),
    mint.plutus({
      script: source(s.wallet, refs),
      redeemer: { data: walletBurnRedeemer() },
      assets: { [s.walletTokenName]: -1n },
    }),
  ];
}

/**
 * Settle the order with `acceptedUnits` accepted, paying everyone by the
 * settlement formula. Signed by the buyer and the board, or by the arbiter
 * with either. Pass `settingsUtxo` whenever the board signs.
 */
export function settleParts(p: {
  terms: OrderTerms;
  walletUtxo: UTxO;
  state: OrderState;
  acceptedUnits: bigint;
  signers: string[];
  settingsUtxo?: UTxO;
  refs: ScriptRefs;
  networkId: 0 | 1;
}): PartEntry[] {
  const t = p.terms;
  const result = settle(t, p.state, p.acceptedUnits, amountIn(p.walletUtxo, t));
  const payments: Array<[string, bigint]> = [
    ...t.farmers.map((f, i): [string, bigint] => [f.address, result.farmerPayouts[i] ?? 0n]),
    [t.feeAddress, result.fee],
    [t.coopAddress, result.coop],
    [t.buyerAddress, result.buyer],
  ];
  return [
    closeOrderParts(
      t,
      p.walletUtxo,
      { kind: "settle", acceptedUnits: p.acceptedUnits },
      p.refs,
      p.networkId,
    ),
    payments
      .filter(([, amount]) => amount > 0n)
      .map(([address, amount]) => pay(t, address, amount)),
    p.settingsUtxo ? referenceInput({ utxo: p.settingsUtxo }) : [],
    signers(p.signers),
  ];
}

/**
 * Refund the buyer in full, before anything is collected: after the deadline
 * (no signatures; pass `validFrom` after it), or before it with the buyer and
 * board signing (pass `settingsUtxo`).
 */
export function refundParts(p: {
  terms: OrderTerms;
  walletUtxo: UTxO;
  signers: string[];
  settingsUtxo?: UTxO;
  validFrom?: number;
  refs: ScriptRefs;
  networkId: 0 | 1;
}): PartEntry[] {
  return [
    closeOrderParts(p.terms, p.walletUtxo, { kind: "refund" }, p.refs, p.networkId),
    pay(p.terms, p.terms.buyerAddress, amountIn(p.walletUtxo, p.terms)),
    p.settingsUtxo ? referenceInput({ utxo: p.settingsUtxo }) : [],
    p.validFrom !== undefined ? validity({ from: p.validFrom }) : [],
    signers(p.signers),
  ];
}
