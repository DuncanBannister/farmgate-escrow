// The farmer: their receipts from each order, what they were paid at the
// gate and what is still to come, and receipts waiting for their signature.
import { useState } from "react";
import { settle } from "farmgate-escrow-off-chain";

import { ApprovalList } from "../components/ApprovalList";
import { Receipt } from "../components/Bits";
import { OrderRows, cap } from "../components/OrderRows";
import type { Connected } from "../lib/chain";
import { namesFor } from "../lib/handoff";
import { useMyOrders } from "../lib/orders";
import { farmerLabel, formatAmount } from "../lib/present";

export function FarmerHome({ me }: { me: Connected }) {
  const [refresh, setRefresh] = useState(0);
  const { orders, error } = useMyOrders(me, "farmer", undefined, refresh);
  const open = (orders ?? []).filter((o) => o.stage !== "closed" && o.state);
  const closed = (orders ?? []).filter((o) => o.stage === "closed");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your deliveries</h1>
          <p>What you have delivered, what you were paid at the farm gate, and what is still to come.</p>
        </div>
      </div>

      <ApprovalList
        me={me}
        role="farmer"
        heading="Waiting for your signature"
        empty="Nothing to sign. When the collector records your delivery at the farm gate, they send you a link to sign your receipt."
      />

      {(error || !orders || orders.length === 0) && (
        <section className="section">
          <h2>Your orders</h2>
          <OrderRows
            orders={orders}
            error={error}
            role="farmer"
            onRetry={() => setRefresh((r) => r + 1)}
            empty={
              <p>
                No orders yet. Your co-op adds you to an order with your wallet address, and it shows here from then
                on, on any device you connect this wallet.
              </p>
            }
          />
        </section>
      )}

      {open.map((o) => {
        const t = o.terms;
        const state = o.state!;
        const names = namesFor(o.openTx, t);
        const s = settle(t, state, state.totalCollected, o.held);
        const mine = t.farmers.map((f, i) => ({ f, i })).filter(({ f }) => f.pkh === me.keyHash);
        return (
          <section className="section" key={o.openTx}>
            <h2>
              <a className="plain" href={`#/farmer/order/${o.openTx}`}>
                {cap(t.product)}
              </a>
            </h2>
            <p className="quiet">
              {t.farmerPricePerUnit > 0n && `${formatAmount(t.farmerPricePerUnit, t.currency)} per ${t.unit}, `}
              {t.advancePct === 0 ? "paid in full at settlement" : `${t.advancePct}% paid at the gate`}.
            </p>
            <div className="receipts">
              {mine.map(({ i }) => {
                const tally = state.tallies[i]!;
                return (
                  <div key={i} className="receipt-with">
                    <Receipt
                      farmer={farmerLabel(names, i)}
                      units={tally.collected}
                      unit={t.unit}
                      product={t.product}
                      advanced={tally.advanced}
                      currency={t.currency}
                    />
                    <p className="to-come">
                      {tally.collected === 0n ? (
                        "Bring your produce to the farm gate to be paid."
                      ) : (
                        <>
                          Still to come at settlement, if the buyer accepts everything:{" "}
                          <strong className="num">{formatAmount(s.farmerPayouts[i]!, t.currency)}</strong>
                        </>
                      )}
                    </p>
                  </div>
                );
              })}
            </div>
            <a href={`#/farmer/order/${o.openTx}`}>See the whole order</a>
          </section>
        );
      })}

      {closed.length > 0 && (
        <section className="section">
          <h2>Settled orders</h2>
          <OrderRows orders={closed} error="" role="farmer" empty={null} />
        </section>
      )}
    </>
  );
}
