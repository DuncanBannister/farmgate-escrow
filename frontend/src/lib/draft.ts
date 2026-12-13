// From the co-op's draft form to a proposal, and from a proposal to the
// order terms the buyer opens. Each check says what to fix.
import { stringToHex } from "@meshsdk/core";
import { ADA, type Currency, type OrderTerms, PLATFORM_FEE_PKH } from "farmgate-escrow-off-chain";

import { keyFrom, toBaseUnits } from "./input";
import type { Party, Proposal } from "./links";
import { priceProblem } from "./status";
import type { SavedCoop } from "./store";

export const FEE_BPS = 100;

/**
 * Where Farmgate's 1% fee is paid: the platform's own address, set as
 * FEE_ADDRESS in .env at the project root and built into the app. Co-ops
 * can't change it, and buyers check it before they sign.
 */
export const PLATFORM_FEE_ADDRESS: string =
  typeof __FEE_ADDRESS__ === "string" ? __FEE_ADDRESS__ : "";

export interface DraftForm {
  product: string;
  unit: string;
  currency: "ada" | "token";
  tokenPolicy: string;
  tokenName: string;
  buyerPrice: string;
  farmerPrice: string;
  maxUnits: string;
  advancePct: number;
  /** As a datetime-local input gives it, read as local time. */
  deadline: string;
  farmers: Array<{ name: string; address: string }>;
  collector: string;
  arbiter: string;
  coopAddress: string;
}

const fail = (text: string): never => {
  throw new Error(text);
};

function amount(input: string, what: string): bigint {
  try {
    return toBaseUnits(input);
  } catch {
    return fail(`${what} should be a number such as 12 or 12.5.`);
  }
}

function key(input: string, what: string): string {
  if (!input.trim()) fail(`Add the ${what}'s address.`);
  try {
    return keyFrom(input);
  } catch {
    return fail(`The ${what}'s address is not a Cardano address. Paste it again from their wallet.`);
  }
}

function address(input: string, what: string): string {
  const a = input.trim();
  key(a, what);
  if (!a.startsWith("addr")) fail(`The ${what} needs a full address (starting addr), not a key hash.`);
  return a;
}

export function currencyOf(f: Pick<DraftForm, "currency" | "tokenPolicy" | "tokenName">): Currency {
  if (f.currency === "ada") return ADA;
  const policy = f.tokenPolicy.trim().toLowerCase();
  if (!/^[0-9a-f]{56}$/.test(policy)) fail("The token's policy id should be 56 letters and digits (0–9, a–f).");
  if (!f.tokenName.trim()) fail("Add the token's name, such as USDM.");
  return { policy, name: stringToHex(f.tokenName.trim()) };
}

/** The proposal a co-op sends to a buyer. Throws an Error that says what to fix. */
export function proposalFrom(
  f: DraftForm,
  coop: SavedCoop,
  now = Date.now(),
  platformFee = PLATFORM_FEE_ADDRESS,
): Proposal {
  if (!platformFee.trim()) fail("Farmgate's fee address isn't set. Add FEE_ADDRESS to .env at the project root.");
  if (key(platformFee, "Farmgate fee") !== PLATFORM_FEE_PKH) {
    fail("The FEE_ADDRESS in .env isn't Farmgate's, so Cardano would refuse the order. Copy it from .env.example.");
  }
  if (!f.product.trim()) fail("Say what produce this order is for.");
  if (!f.unit.trim()) fail("Say what one unit is, such as a 60 kg bag.");
  const currency = currencyOf(f);
  const buyerPricePerUnit = amount(f.buyerPrice, "The buyer price");
  const farmerPricePerUnit = amount(f.farmerPrice, "The farmer price");
  const prices = priceProblem(buyerPricePerUnit, farmerPricePerUnit, FEE_BPS);
  if (prices) fail(prices);
  if (!/^\d+$/.test(f.maxUnits.trim()) || BigInt(f.maxUnits.trim()) === 0n) {
    fail("The most units should be a whole number above zero.");
  }
  if (!(f.advancePct >= 0 && f.advancePct <= 100 && Number.isInteger(f.advancePct))) {
    fail("The advance should be a whole percentage from 0 to 100.");
  }
  const deadline = new Date(f.deadline).getTime();
  if (!Number.isFinite(deadline)) fail("Choose a deadline.");
  if (deadline < now + 3_600_000) fail("The deadline should be at least an hour from now.");
  if (f.farmers.length === 0) fail("Add at least one farmer.");
  const farmers = f.farmers.map((x, i) => {
    const name = x.name.trim() || `Farmer ${i + 1}`;
    return { name, address: address(x.address, name), keyHash: key(x.address, name) };
  });
  const approvers: Party[] = coop.board.slice(0, coop.threshold).map((b) => ({ name: b.label, keyHash: b.keyHash }));
  return {
    v: 1,
    coopName: coop.name,
    product: f.product.trim(),
    unit: f.unit.trim(),
    currency,
    buyerPricePerUnit,
    farmerPricePerUnit,
    maxUnits: BigInt(f.maxUnits.trim()),
    advancePct: f.advancePct,
    feeBps: FEE_BPS,
    deadline,
    farmers,
    collector: { name: "Collector", keyHash: key(f.collector, "collector") },
    arbiter: { name: "Arbiter", keyHash: key(f.arbiter, "arbiter") },
    coopAddress: address(f.coopAddress, "co-op"),
    feeAddress: address(platformFee, "Farmgate fee"),
    settingsPolicy: coop.settingsPolicy,
    settingsTokenName: coop.settingsTokenName,
    approvers,
  };
}

/**
 * Why a buyer shouldn't sign this proposal's fee terms, or undefined when
 * the 1% fee goes to Farmgate as it should.
 */
export function feeProblem(p: Proposal, platformFee = PLATFORM_FEE_ADDRESS): string | undefined {
  if (!platformFee.trim()) return "Farmgate's fee address isn't set. Add FEE_ADDRESS to .env at the project root.";
  if (p.feeAddress !== platformFee.trim()) {
    return "This proposal's platform fee would not go to Farmgate. Ask the co-op to send a new link from Farmgate.";
  }
  if (p.feeBps !== FEE_BPS) return "This proposal's platform fee isn't Farmgate's 1%. Ask the co-op to send a new link.";
  return undefined;
}

/** The order terms a buyer opens from a proposal. */
export function termsFrom(
  p: Proposal,
  buyer: { keyHash: string; address: string },
  seed: { txHash: string; outputIndex: number },
): OrderTerms {
  return {
    seed,
    product: p.product,
    unit: p.unit,
    currency: p.currency,
    buyer: buyer.keyHash,
    buyerAddress: buyer.address,
    coopAddress: p.coopAddress,
    collector: p.collector.keyHash,
    arbiter: p.arbiter.keyHash,
    feeAddress: p.feeAddress,
    settingsPolicy: p.settingsPolicy,
    settingsTokenName: p.settingsTokenName,
    buyerPricePerUnit: p.buyerPricePerUnit,
    farmerPricePerUnit: p.farmerPricePerUnit,
    maxUnits: p.maxUnits,
    advancePct: p.advancePct,
    feeBps: p.feeBps,
    deadline: p.deadline,
    farmers: p.farmers.map((f) => ({ pkh: f.keyHash, address: f.address })),
  };
}

/** Whether an order on chain is the one a proposal describes. */
export const opensProposal = (t: OrderTerms, p: Proposal) =>
  t.settingsPolicy === p.settingsPolicy &&
  t.product === p.product &&
  t.deadline === p.deadline &&
  t.maxUnits === p.maxUnits &&
  t.farmers.length === p.farmers.length &&
  t.farmers.every((f, i) => f.pkh === p.farmers[i]!.keyHash);
