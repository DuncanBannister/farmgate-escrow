// One order, found from the transaction that opened it: a plain summary
// first, then its ledger of collections, then the actions its people take.
import { useCallback, useEffect, useState } from "react";
import { WALLET_BASE_LOVELACE, isAda } from "farmgate-escrow-off-chain";

import { TxLink } from "../components/Signing";
import { type Connected, type LoadedOrder, loadOrder } from "../lib/chain";
import { type Pending, fund, prepareCollect, prepareRefund, prepareSettle } from "../lib/flows";
import { short } from "../lib/input";
import { formatAdvanceTradeoff, formatAmount, orderSummary, settlementPreviewRows } from "../lib/present";
import { loadCoop } from "../lib/store";

type Route = "buyer-board" | "arbiter-board" | "arbiter-buyer";

export function OrderView(props: {
  openTx: string;
  me: Connected | null;
  refreshKey: number;
  onPending: (p: Pending) => void;
}) {
  const [o, setO] = useState<LoadedOrder | null>(null);
  const [error, setError] = useState("");
  const [log, setLog] = useState("");
  const [busy, setBusy] = useState(false);
  const [farmerIx, setFarmerIx] = useState(0);
  const [units, setUnits] = useState("10");
  const [accepted, setAccepted] = useState("");
  const [route, setRoute] = useState<Route>("buyer-board");

  const reload = useCallback(() => {
    setError("");
    loadOrder(props.openTx).then(
      (x) => {
        setO(x);
        setAccepted((a) => a || String(x.live?.state.totalCollected ?? 0n));
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [props.openTx]);

  useEffect(reload, [reload, props.refreshKey]);

  if (error) return <section className="panel error">{error}</section>;
  if (!o) return <section className="panel">Reading the order from the chain…</section>;

  const t = o.terms;
  const coop = loadCoop();
  const board = (coop?.board ?? []).slice(0, coop?.threshold ?? 0);
  const live = o.live;
  const state = live?.state;
  const money = (n: bigint) => formatAmount(n, t.currency);
  const needed = t.maxUnits * t.buyerPricePerUnit + (isAda(t.currency) ? WALLET_BASE_LOVELACE : 0n);
  const shortfall = live && state && state.totalCollected === 0n ? needed - live.amount : 0n;
  const acceptedUnits = BigInt(/^\d+$/.test(accepted) ? accepted : "0");

  const act = async (f: () => Promise<Pending | string>) => {
    if (!props.me) return setError("Connect a wallet first.");
    setBusy(true);
    setError("");
    try {
      const r = await f();
      if (typeof r === "string") reload();
      else props.onPending(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setLog("");
    }
  };

  const settleSigners = () => {
    const buyer = { keyHash: t.buyer, label: "Buyer" };
    const arbiter = { keyHash: t.arbiter, label: "Arbiter" };
    if (route === "buyer-board") return [buyer, ...board];
    if (route === "arbiter-board") return [arbiter, ...board];
    return [arbiter, buyer];
  };

  return (
    <>
      <section className="panel">
        <h2>
          {t.product} <span className={live ? "badge open" : "badge closed"}>{live ? "open" : "closed"}</span>
        </h2>
        <p className="summary">{orderSummary(t)}</p>
        <p className="tradeoff">{formatAdvanceTradeoff(t)}</p>
        {live && state && (
          <p>
            Held in escrow: <strong>{money(live.amount)}</strong>
            {!isAda(t.currency) && ` (plus ${formatAmount(live.lovelace, { policy: "", name: "" })})`}. Collected{" "}
            {state.totalCollected.toString()} of {t.maxUnits.toString()} {t.unit}.
          </p>
        )}
      </section>

      {state && (
        <section className="panel">
          <h3>Collections</h3>
          <table>
            <thead>
              <tr>
                <th>Farmer</th>
                <th>Delivered</th>
                <th>Paid at collection</th>
              </tr>
            </thead>
            <tbody>
              {t.farmers.map((f, i) => (
                <tr key={i}>
                  <td>
                    Farmer {i + 1} <code className="small">{short(f.address)}</code>
                  </td>
                  <td>
                    {state.tallies[i]!.collected.toString()} {t.unit}
                  </td>
                  <td>{money(state.tallies[i]!.advanced)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {live && state && (
        <section className="panel actions">
          {shortfall > 0n && (
            <div className="action">
              <h3>Fund</h3>
              <p>The buyer deposits the full order value: {money(shortfall)} still to go.</p>
              <button
                className="primary"
                disabled={busy}
                onClick={() => act(() => fund(props.me!, o, shortfall, setLog))}
              >
                Deposit {money(shortfall)}
              </button>
            </div>
          )}

          <div className="action">
            <h3>Record a collection</h3>
            <p>The farmer and the collector both sign the receipt, with the board's approval.</p>
            <div className="row">
              <select value={farmerIx} onChange={(e) => setFarmerIx(Number(e.target.value))}>
                {t.farmers.map((_, i) => (
                  <option key={i} value={i}>
                    Farmer {i + 1}
                  </option>
                ))}
              </select>
              <input value={units} onChange={(e) => setUnits(e.target.value)} size={6} /> {t.unit}
              <button
                disabled={busy || shortfall > 0n || !/^\d+$/.test(units)}
                onClick={() => act(() => prepareCollect(props.me!, o, farmerIx, BigInt(units), board))}
              >
                Prepare collection
              </button>
            </div>
          </div>

          <div className="action">
            <h3>Settle</h3>
            <p>
              Accepted units:{" "}
              <input value={accepted} onChange={(e) => setAccepted(e.target.value)} size={6} /> of{" "}
              {state.totalCollected.toString()} collected
            </p>
            <table>
              <tbody>
                {settlementPreviewRows(t, state, acceptedUnits, live.amount).map((r) => (
                  <tr key={r.party}>
                    <td>{r.party}</td>
                    <td>{money(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row">
              <select value={route} onChange={(e) => setRoute(e.target.value as Route)}>
                <option value="buyer-board">Buyer and board agree</option>
                <option value="arbiter-board">Dispute: arbiter and board</option>
                <option value="arbiter-buyer">Dispute: arbiter and buyer</option>
              </select>
              <button
                disabled={busy || acceptedUnits > state.totalCollected}
                onClick={() => act(() => prepareSettle(props.me!, o, acceptedUnits, settleSigners()))}
              >
                Prepare settlement
              </button>
            </div>
          </div>

          {state.totalCollected === 0n && (
            <div className="action">
              <h3>Cancel and refund</h3>
              <p>Before any collection, the buyer and board can cancel; after the deadline, the buyer alone.</p>
              <button
                disabled={busy}
                onClick={() =>
                  act(() =>
                    prepareRefund(
                      props.me!,
                      o,
                      Date.now() > t.deadline ? [{ keyHash: t.buyer, label: "Buyer" }] : [
                        { keyHash: t.buyer, label: "Buyer" },
                        ...board,
                      ],
                    ),
                  )
                }
              >
                Prepare refund
              </button>
            </div>
          )}
          {log && <p className="status">{log}</p>}
        </section>
      )}

      <section className="panel">
        <details>
          <summary>Technical details</summary>
          <dl className="small">
            <dt>Opened in</dt>
            <dd>
              <TxLink hash={o.openTx} />
            </dd>
            <dt>Order wallet (ContractsLibrary smart wallet)</dt>
            <dd>
              <code>{o.scripts.walletAddress}</code>
            </dd>
            <dt>Order admin script</dt>
            <dd>
              <code>{o.scripts.orderAdminHash}</code>
            </dd>
            <dt>Co-op settings policy</dt>
            <dd>
              <code>{t.settingsPolicy}</code>
            </dd>
          </dl>
        </details>
      </section>
    </>
  );
}
