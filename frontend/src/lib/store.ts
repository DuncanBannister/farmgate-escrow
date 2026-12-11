// What this browser remembers between visits: the co-op it launched and the
// orders it opened. Everything else is read from the chain.
export interface SavedCoop {
  settingsPolicy: string;
  settingsTokenName: string;
  board: Array<{ label: string; keyHash: string }>;
  threshold: number;
}

export interface SavedOrder {
  openTx: string;
  title: string;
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
