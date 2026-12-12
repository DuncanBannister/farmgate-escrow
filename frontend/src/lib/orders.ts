// A person's orders, found on the chain from their wallet, with each order's
// stage. Works from any browser: nothing here depends on local storage.
import { useEffect, useState } from "react";
import { type OrderState, type OrderTerms, WALLET_BASE_LOVELACE, isAda, orderScripts, readOrder } from "farmgate-escrow-off-chain";

import { type Connected, NETWORK_ID, allOrders, provider } from "./chain";

export type Role = "coop" | "buyer" | "farmer";
export type Stage = "deposit" | "collecting" | "closed";

export interface MyOrder {
  openTx: string;
  terms: OrderTerms;
  stage: Stage;
  held: bigint;
  collected: bigint;
  /** The order's recorded deliveries, while it is open. */
  state?: OrderState;
}

export const STAGES: Array<{ key: Stage | "agreed"; label: string }> = [
  { key: "agreed", label: "Terms agreed" },
  { key: "deposit", label: "Buyer pre-finances" },
  { key: "collecting", label: "Collecting at the farm gate" },
  { key: "closed", label: "Settled" },
];

export function stageOf(t: OrderTerms, live: Awaited<ReturnType<typeof readOrder>>): Stage {
  if (!live) return "closed";
  const needed = t.maxUnits * t.buyerPricePerUnit + (isAda(t.currency) ? WALLET_BASE_LOVELACE : 0n);
  return live.state.totalCollected === 0n && live.amount < needed ? "deposit" : "collecting";
}

/** Which of a person's roles an order involves them in. */
export function rolesIn(t: OrderTerms, me: Connected, coopPolicy?: string): Role[] {
  const roles: Role[] = [];
  if (
    t.settingsPolicy === coopPolicy ||
    t.collector === me.keyHash ||
    t.coopAddress === me.address
  )
    roles.push("coop");
  if (t.buyer === me.keyHash) roles.push("buyer");
  if (t.farmers.some((f) => f.pkh === me.keyHash)) roles.push("farmer");
  return roles;
}

export function useMyOrders(me: Connected | null, role: Role, coopPolicy?: string, refresh = 0) {
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!me) return;
    let stop = false;
    setOrders(null);
    (async () => {
      const mine = (await allOrders()).filter((o) => rolesIn(o.terms, me, coopPolicy).includes(role));
      const withState = await Promise.all(
        mine.map(async (o) => {
          const live = await readOrder(provider, orderScripts(o.terms, NETWORK_ID), o.terms.currency).catch(
            () => undefined,
          );
          return {
            ...o,
            stage: stageOf(o.terms, live),
            held: live?.amount ?? 0n,
            collected: live?.state.totalCollected ?? 0n,
            state: live?.state,
          };
        }),
      );
      if (!stop) setOrders(withState);
    })().catch((e) => !stop && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      stop = true;
    };
  }, [me, role, coopPolicy, refresh]);
  return { orders, error };
}
