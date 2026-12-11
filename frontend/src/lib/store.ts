import type { Pending } from "./flows";

// What this browser remembers between visits: the co-op it launched and the
// orders it opened, the approvals it is part of. The chain is the record:
// everything here can be found again from a wallet, except approvals still
// waiting for signatures, which live here and in their links.
export interface SavedCoop {
  name: string;
  settingsPolicy: string;
  settingsTokenName: string;
  board: Array<{ label: string; keyHash: string }>;
  threshold: number;
}

export interface SavedOrder {
  openTx: string;
  title: string;
  /** Farmers' names, which live only off-chain, in order. */
  farmerNames?: string[];
}

const read = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "") as T;
  } catch {
    return fallback;
  }
};

export const loadCoop = () => read<SavedCoop | null>("farmgate.coop", null);
export const saveCoop = (c: SavedCoop) => localStorage.setItem("farmgate.coop", JSON.stringify(c));
export const loadOrders = () => read<SavedOrder[]>("farmgate.orders", []);
export const rememberOrder = (o: SavedOrder) =>
  localStorage.setItem(
    "farmgate.orders",
    JSON.stringify([o, ...loadOrders().filter((x) => x.openTx !== o.openTx)]),
  );

/** Proposals a co-op drafted, or a buyer received, keyed by their link text. */
export interface SavedProposal {
  title: string;
  at: number;
  /** Who kept it: the co-op that drafted it, the buyer who received it, or both. */
  by?: Array<"coop" | "buyer">;
}
export const loadProposals = () => read<Record<string, SavedProposal>>("farmgate.proposals", {});
export const rememberProposal = (code: string, title: string, by?: "coop" | "buyer") => {
  const all = loadProposals();
  const before = all[code];
  const kept = new Set([...(before?.by ?? []), ...(by ? [by] : [])]);
  all[code] = { title, at: before?.at ?? Date.now(), by: [...kept] };
  localStorage.setItem("farmgate.proposals", JSON.stringify(all));
};
export function forgetProposal(code: string) {
  const all = loadProposals();
  delete all[code];
  localStorage.setItem("farmgate.proposals", JSON.stringify(all));
}

export const farmerNamesFor = (openTx: string) => loadOrders().find((o) => o.openTx === openTx)?.farmerNames;

/** Approvals this browser prepared or opened, until they are submitted or dropped. */
export const loadInbox = () => read<Record<string, Pending & { submitted?: string }>>("farmgate.inbox", {});
export const inboxKey = (p: Pending) => `${p.createdAt}-${p.title}`;
export function keepInInbox(p: Pending & { submitted?: string }) {
  localStorage.setItem("farmgate.inbox", JSON.stringify({ ...loadInbox(), [inboxKey(p)]: p }));
}
export function dropFromInbox(p: Pending) {
  const all = loadInbox();
  delete all[inboxKey(p)];
  localStorage.setItem("farmgate.inbox", JSON.stringify(all));
}

export const lastWallet = () => localStorage.getItem("farmgate.wallet");
export const rememberWallet = (name: string | null) =>
  name ? localStorage.setItem("farmgate.wallet", name) : localStorage.removeItem("farmgate.wallet");
