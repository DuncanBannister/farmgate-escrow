// Every script an order needs, derived from its terms and the on-chain
// blueprint. The derivation order avoids a cycle: the wallet's hash depends on
// its admin (order_admin), so order_admin takes only the terms, and the rule
// scripts, which need the wallet, come after it.
import {
  type PlutusScript,
  type TxInput,
  applyParamsToScript,
  resolveScriptHash,
} from "@meshsdk/core";
import {
  type Credential,
  SETTINGS_TOKEN_NAME,
  assetDepositAllowListScript,
  credentialToData,
  fullRecipientAllowListScript,
  settingsScript,
  smartWalletScript,
  smartWalletScriptAddress,
} from "@contracts-library/meshjs";

import { bundledBlueprint } from "./blueprint.generated.js";

/** The asset name of the co-op settings token (ContractsLibrary's). */
export { SETTINGS_TOKEN_NAME };
import { type OrderTerms, isAda, termsToData } from "./terms.js";

export const LANGUAGE_VERSION = "V3" as const;

/** The parts of the CIP-57 blueprint (blueprint/plutus.json) used here. */
export type Blueprint = {
  [k: string]: unknown;
  preamble?: { plutusVersion?: string; [k: string]: unknown };
  validators: Array<{ title: string; compiledCode: string; hash?: string; [k: string]: unknown }>;
};

/** Asset name of every order's wallet token: "ORDER". */
export const WALLET_TOKEN_NAME = "4f52444552";

export interface OrderScripts {
  orderAdmin: PlutusScript;
  orderAdminHash: string;
  wallet: PlutusScript;
  walletHash: string;
  walletAddress: string;
  walletTokenName: string;
  orderRules: PlutusScript;
  allowList: PlutusScript;
  depositAllowList: PlutusScript;
}

function compiledCode(blueprint: Blueprint, title: string): string {
  const v = blueprint.validators.find((x) => x.title === title);
  if (!v) {
    const known = blueprint.validators.map((x) => x.title).join(", ");
    throw new Error(`Validator "${title}" is not in the blueprint. It has: ${known}`);
  }
  return v.compiledCode;
}

const apply = (code: string, params: unknown[]): PlutusScript => ({
  code: applyParamsToScript(code, params as never, "Mesh"),
  version: LANGUAGE_VERSION,
});

const hashOf = (s: PlutusScript) => resolveScriptHash(s.code, s.version);

export function orderScripts(
  t: OrderTerms,
  networkId: 0 | 1,
  blueprint: Blueprint | null = bundledBlueprint,
): OrderScripts {
  if (!blueprint) {
    throw new Error(
      "No on-chain blueprint is available. Run `just build` at the project root " +
        "(it writes blueprint/plutus.json), then try again.",
    );
  }
  const terms = termsToData(t);

  const orderAdmin = apply(compiledCode(blueprint, "order_admin.order_admin.withdraw"), [terms]);
  const orderAdminHash = hashOf(orderAdmin);

  const wallet = smartWalletScript({
    seedUtxo: t.seed as TxInput,
    settingsPolicy: t.settingsPolicy,
    settingsTokenName: t.settingsTokenName,
    walletTokenName: WALLET_TOKEN_NAME,
    admin: { kind: "script", hash: orderAdminHash },
  });
  const walletHash = hashOf(wallet);
  const walletCredential: Credential = { kind: "script", hash: walletHash };

  const orderRules = apply(compiledCode(blueprint, "order_rules.order_rules.withdraw"), [
    credentialToData(walletCredential),
    WALLET_TOKEN_NAME,
    terms,
  ]);

  // Money can only ever leave the wallet for the order's own parties.
  const allowList = fullRecipientAllowListScript({
    wallet: walletCredential,
    walletTokenName: WALLET_TOKEN_NAME,
    allowed: [...t.farmers.map((f) => f.address), t.coopAddress, t.buyerAddress, t.feeAddress],
  });

  // Deposits may only be in the order's currency. The library always allows
  // lovelace, so an ADA order allows no token at all, and a stablecoin order
  // allows exactly that one token.
  const depositAllowList = assetDepositAllowListScript({
    wallet: walletCredential,
    walletTokenName: WALLET_TOKEN_NAME,
    allowed: isAda(t.currency) ? [] : [[t.currency.policy, [t.currency.name]]],
  });

  return {
    orderAdmin,
    orderAdminHash,
    wallet,
    walletHash,
    walletAddress: smartWalletScriptAddress(wallet, networkId),
    walletTokenName: WALLET_TOKEN_NAME,
    orderRules,
    allowList,
    depositAllowList,
  };
}

/**
 * The co-op's settings contract (from ContractsLibrary), which holds the
 * board's member list and signing threshold. `applyAuth` may change it.
 */
export function coopSettingsScript(seed: TxInput, applyAuth: Credential): PlutusScript {
  return settingsScript({
    seedUtxo: seed,
    proposeAuth: applyAuth,
    applyAuth,
    applyDelay: 0,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
}
