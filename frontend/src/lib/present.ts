// Plain-language views of an order: what people read before any hash or
// address. All amounts are whole units of the order's currency (lovelace for
// ADA); tokens are shown with six decimals, like ADA.
import {
  type Currency,
  type OrderState,
  type OrderTerms,
  advanceFor,
  isAda,
  settle,
} from "farmgate-escrow-off-chain";

const DECIMALS = 6n;
const SCALE = 10n ** DECIMALS;

/** The currency's display name: "ADA", or the token's asset name as text. */
export function currencyName(c: Currency): string {
  if (isAda(c)) return "ADA";
  const bytes = c.name.match(/../g)?.map((h) => parseInt(h, 16)) ?? [];
  const text = new TextDecoder().decode(new Uint8Array(bytes));
  return /^[\x20-\x7e]+$/.test(text) ? text : c.name;
}

/** e.g. 5_171_500_000n in ADA → "5,171.5 ADA". */
export function formatAmount(amount: bigint, c: Currency): string {
  const whole = amount / SCALE;
  const frac = (amount % SCALE).toString().padStart(Number(DECIMALS), "0").replace(/0+$/, "");
  const wholeText = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${wholeText}${frac ? `.${frac}` : ""} ${currencyName(c)}`;
}

const count = (n: bigint) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** The live line under the advance setting. */
export function formatAdvanceTradeoff(t: OrderTerms): string {
  if (t.advancePct === 0) {
    return "Farmers are paid in full at settlement. Buyer pre-finance at risk: none.";
  }
  const perUnit = formatAmount(advanceFor(t, 1n), t.currency);
  const atRisk = formatAmount(advanceFor(t, t.maxUnits), t.currency);
  return `Farmers receive ${perUnit} per unit at collection. Buyer pre-finance at risk: up to ${atRisk}.`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDeadline(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} UTC`;
}

/** One sentence describing the order, shown before any hashes. */
export function orderSummary(t: OrderTerms): string {
  const advance =
    t.advancePct === 0 ? "nothing advanced (paid after sale)" : `${t.advancePct}% advanced at collection`;
  return (
    `${t.product}, up to ${count(t.maxUnits)} × ${t.unit}. ` +
    `Buyer pays ${formatAmount(t.buyerPricePerUnit, t.currency)} per unit, ` +
    `farmers get ${formatAmount(t.farmerPricePerUnit, t.currency)} per unit, ${advance}. ` +
    `Deadline ${formatDeadline(t.deadline)}.`
  );
}

/** A farmer's name if the co-op gave one, else "Farmer 2". */
export const farmerLabel = (names: string[] | undefined, i: number) => names?.[i]?.trim() || `Farmer ${i + 1}`;

/** "Ana", "Ana and Ben", "Ana, Ben and Chi". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Date and time in UTC, as people read it: "13 Dec 2026, 18:00 UTC". */
export const formatWhen = (ms: number) => formatDeadline(ms);

export interface PreviewRow {
  party: string;
  address: string;
  amount: bigint;
}

/** Who gets what if the order settles now with `accepted` units. */
export function settlementPreviewRows(
  t: OrderTerms,
  state: OrderState,
  accepted: bigint,
  walletAmount: bigint,
  farmerNames: string[] = [],
): PreviewRow[] {
  const s = settle(t, state, accepted, walletAmount);
  return [
    ...t.farmers.map((f, i) => ({
      party: farmerLabel(farmerNames, i),
      address: f.address,
      amount: s.farmerPayouts[i]!,
    })),
    { party: "Platform fee", address: t.feeAddress, amount: s.fee },
    { party: "Co-op", address: t.coopAddress, amount: s.coop },
    { party: "Buyer refund", address: t.buyerAddress, amount: s.buyer },
  ];
}
