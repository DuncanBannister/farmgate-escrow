// One order, seen by one of its people: a plain summary first, where it
// stands, the farm-gate receipts, the escrow panel, and only the actions
// that person takes.
import { useCallback, useEffect, useState } from "react";
import { type Currency, WALLET_BASE_LOVELACE, advanceFor, isAda } from "farmgate-escrow-off-chain";

import { ApprovalList } from "../components/ApprovalList";
import { Problem, Receipt, Track, TxLink, Working } from "../components/Bits";
import { Escrow } from "../components/Escrow";
import { cap } from "../components/OrderRows";
import { type Connected, type LoadedOrder, loadOrder, readBoard } from "../lib/chain";
import { type Pending, fund, prepareCollect, prepareRefund, prepareSettle } from "../lib/flows";
import { approveRoute, namesFor, startApproval } from "../lib/handoff";
import { short } from "../lib/input";
import { type Role, stageOf } from "../lib/orders";
import {
  type PreviewRow,
  farmerLabel,
  formatAdvanceTradeoff,
  formatAmount,
  formatWhen,
  joinNames,
  orderSummary,
  settlementPreviewRows,
} from "../lib/present";
import { plainError } from "../lib/status";
import { loadCoop } from "../lib/store";

type Signer = { keyHash: string; label: string };

/** The board members who approve, labelled from this browser's co-op where it matches. */
async function approversFor(o: LoadedOrder): Promise<Signer[]> {
  const saved = loadCoop();
  const known = saved?.settingsPolicy === o.terms.settingsPolicy ? saved : null;
  const board = await readBoard(o.terms.settingsPolicy, o.terms.settingsTokenName).catch(() => undefined);
  if (!board) return known ? known.board.slice(0, known.threshold) : [];
  return board.members.slice(0, board.threshold).map((keyHash, i) => ({
    keyHash,
    label: known?.board.find((b) => b.keyHash === keyHash)?.label ?? `Board member ${i + 1}`,
  }));
}

export function OrderPage({ me, role, openTx }: { me: Connected; role: Role; openTx: string }) {
  const [o, setO] = useState<LoadedOrder | null>(null);
  const [approvers, setApprovers] = useState<Signer[]>([]);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let stop = false;
    setError("");
    loadOrder(openTx).then(
      async (x) => {
        if (stop) return;
        setO(x);
        const a = await approversFor(x);
        if (!stop) setApprovers(a);
      },
      (e) => !stop && setError(plainError(e)),
    );
    return () => {
      stop = true;
    };
  }, [openTx, tick]);

  if (error && !o) {
    return (
      <section className="approve">
        <h1>This order could not be read</h1>
        <p className="lede">{error}</p>
        <div className="actions-row">
          <button onClick={reload}>Try again</button>
          <a className="button" href={`#/${role}`}>
            Back to my orders
          </a>
        </div>
      </section>
    );
  }
  if (!o) return <Working text="Reading the order from Cardano" />;

  const t = o.terms;
  const live = o.live;
  const state = live?.state;
  const stage = stageOf(t, live);
  const names = namesFor(openTx, t);
  const money = (n: bigint) => formatAmount(n, t.currency);
  const value = t.maxUnits * t.buyerPricePerUnit;
  const needed = value + (isAda(t.currency) ? WALLET_BASE_LOVELACE : 0n);
  const paidAtGate = state?.tallies.reduce((a, x) => a + x.advanced, 0n) ?? 0n;
  const collected = state?.totalCollected ?? 0n;
  const maxRisk = advanceFor(t, t.maxUnits);
  // The buyer sees the split beside the accepted-units field instead.
  const preview = live && state && collected > 0n && role !== "buyer" ? settlementPreviewRows(t, state, collected, live.amount, names) : [];

  const farmerOrder = t.farmers
    .map((f, i) => ({ f, i }))
    .sort((a, b) => Number(b.f.pkh === me.keyHash) - Number(a.f.pkh === me.keyHash));

  return (
    <>
      <div className="page-head order-head">
        <div>
          <p className="back">
            <a href={`#/${role}`}>{role === "coop" ? "Your co-op" : role === "buyer" ? "Your purchases" : "Your deliveries"}</a>
          </p>
          <h1>{cap(t.product)}</h1>
          <p>{orderSummary(t)}</p>
        </div>
      </div>
      <Track stage={stage} />

      <div className="order order-body">
        <div>
          {stage === "closed" ? (
            <p className="note">
              This order is closed: it was settled or refunded and everyone has been paid.{" "}
              <TxLink hash={openTx}>See its history on the explorer</TxLink>
            </p>
          ) : (
            <p className="tradeoff">{formatAdvanceTradeoff(t)}</p>
          )}

          {live && state && role === "buyer" && (
            <BuyerActions me={me} o={o} approvers={approvers} names={names} onDone={reload} needed={needed} />
          )}
          {live && state && role === "coop" && (
            <CoopActions me={me} o={o} approvers={approvers} names={names} onDone={reload} needed={needed} />
          )}
          {role === "farmer" && (
            <FarmerNote me={me} o={o} names={names} />
          )}

          <ApprovalList me={me} orderTx={openTx} role={role} heading="Approvals for this order" />

          <section className="section">
            <h2>Farm-gate receipts</h2>
            {collected === 0n && <p className="quiet">No produce collected yet. Each delivery adds to a farmer's receipt.</p>}
            <div className="receipts">
              {farmerOrder.map(({ f, i }) => (
                <Receipt
                  key={i}
                  farmer={farmerLabel(names, i) + (f.pkh === me.keyHash ? " (you)" : "")}
                  units={state?.tallies[i]?.collected ?? 0n}
                  unit={t.unit}
                  product={t.product}
                  advanced={state?.tallies[i]?.advanced ?? 0n}
                  currency={t.currency}
                />
              ))}
            </div>
          </section>

          <section className="section">
            <details className="more">
              <summary>Details on Cardano</summary>
              <dl className="facts">
                <div>
                  <dt>Opened in</dt>
                  <dd>
                    <TxLink hash={openTx} />
                  </dd>
                </div>
                <div>
                  <dt>Escrow address</dt>
                  <dd className="hash">{o.scripts.walletAddress}</dd>
                </div>
                <div>
                  <dt>Co-op settings</dt>
                  <dd className="hash">{short(t.settingsPolicy)}</dd>
                </div>
                <div>
                  <dt>Approves for the co-op</dt>
                  <dd>{approvers.length ? joinNames(approvers.map((a) => a.label)) : "Not read yet"}</dd>
                </div>
              </dl>
            </details>
          </section>
        </div>

        <Escrow
          label={live ? "Held in escrow" : "Escrow"}
          big={live ? money(live.amount) : "Closed"}
          sub={live ? `Pre-financed value ${money(value)}` : undefined}
          rows={[
            { label: "Paid at the gate", value: money(paidAtGate), risk: paidAtGate > 0n },
            { label: "Most at risk", value: maxRisk === 0n ? "Nothing" : money(maxRisk), risk: maxRisk > 0n },
            { label: "Collected", value: `${collected} of ${t.maxUnits} × ${t.unit}` },
            { label: "Deadline", value: formatWhen(t.deadline) },
          ]}
        >
          {preview.length > 0 && (
            <>
              <h3 className="small-h">If it settles now, with all {collected.toString()} units accepted</h3>
              <SplitTable rows={preview} currency={t.currency} />
            </>
          )}
        </Escrow>
      </div>
    </>
  );
}

function SplitTable({ rows, currency }: { rows: PreviewRow[]; currency: Currency }) {
  const total = rows.reduce((a, r) => a + r.amount, 0n);
  return (
    <table className="split">
      <tbody>
        {rows.map((r) => (
          <tr key={r.party + r.address}>
            <td>{r.party}</td>
            <td>{formatAmount(r.amount, currency)}</td>
          </tr>
        ))}
        <tr className="total">
          <td>Paid out of escrow</td>
          <td>{formatAmount(total, currency)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Runs one action: status line, plain errors, and where to go next. */
function useAction(me: Connected, onDone: () => void) {
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const run = async (f: (log: (s: string) => void) => Promise<Pending | string>) => {
    setBusy(true);
    setError("");
    setDone("");
    try {
      const r = await f(setLog);
      if (typeof r === "string") {
        setDone(r);
        onDone();
        return;
      }
      const started = await startApproval(me, r, setLog);
      if ("submitted" in started) {
        setDone(started.submitted);
        onDone();
      } else {
        window.location.hash = `#/${approveRoute(started.pending)}`;
      }
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
      setLog("");
    }
  };
  const status = (
    <>
      <Working text={log} />
      <Problem text={error} />
      {done && (
        <p className="note">
          Done and on Cardano. <TxLink hash={done}>See it on the explorer</TxLink>
        </p>
      )}
    </>
  );
  return { run, busy, status };
}

type ActionProps = {
  me: Connected;
  o: LoadedOrder;
  approvers: Signer[];
  names: string[];
  onDone: () => void;
  needed: bigint;
};

function settleSummary(o: LoadedOrder, accepted: bigint, rows: PreviewRow[]) {
  const t = o.terms;
  return [
    `The buyer accepts ${accepted} of the ${o.live!.state.totalCollected} × ${t.unit} delivered.`,
    ...rows
      .filter((r) => r.amount > 0n)
      .map((r) =>
        r.party === "Buyer refund"
          ? `The buyer gets back ${formatAmount(r.amount, t.currency)}.`
          : `${r.party} receives ${formatAmount(r.amount, t.currency)}.`,
      ),
    "The order then closes.",
  ];
}

function AcceptedInput(props: { value: string; max: bigint; unit: string; onChange: (v: string) => void }) {
  return (
    <label className="narrow">
      Units you accept
      <input inputMode="numeric" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
      <span className="help">
        Up to {props.max.toString()} × {props.unit}, the amount delivered.
      </span>
    </label>
  );
}

const parseUnits = (s: string) => (/^\d+$/.test(s.trim()) ? BigInt(s.trim()) : undefined);

function BuyerActions({ me, o, approvers, names, onDone, needed }: ActionProps) {
  const t = o.terms;
  const live = o.live!;
  const state = live.state;
  const isBuyer = me.keyHash === t.buyer;
  const shortfall = state.totalCollected === 0n && live.amount < needed ? needed - live.amount : 0n;
  const [accepted, setAccepted] = useState(state.totalCollected.toString());
  const { run, busy, status } = useAction(me, onDone);
  const units = parseUnits(accepted);
  const valid = units !== undefined && units <= state.totalCollected;
  const rows = valid ? settlementPreviewRows(t, state, units, live.amount, names) : [];
  const buyer = { keyHash: t.buyer, label: "Buyer" };
  const afterDeadline = Date.now() > t.deadline;

  if (!isBuyer) {
    return (
      <p className="warn">
        Only the buyer's wallet can act on this order. You are connected as a different wallet.
      </p>
    );
  }

  return (
    <>
      {shortfall > 0n && (
        <section className="section">
          <h2>Deposit to start collection</h2>
          <p>
            The order is open. Deposit {formatAmount(shortfall, t.currency)} into escrow and the co-op can start
            collecting at the farm gate. It is held by the order's rules, not by the co-op.
          </p>
          <div className="actions-row">
            <button className="go" disabled={busy} onClick={() => run((log) => fund(me, o, shortfall, log))}>
              Deposit {formatAmount(shortfall, t.currency)}
            </button>
            <span className="fine">Only your signature is needed.</span>
          </div>
          {status}
        </section>
      )}

      {state.totalCollected > 0n && (
        <section className="section">
          <h2>Confirm delivery and settle</h2>
          <p>
            When the produce has arrived, say how many units you accept. Farmers are paid the rest of what they are
            owed, the co-op its margin, and anything left comes back to you.
          </p>
          <AcceptedInput value={accepted} max={state.totalCollected} unit={t.unit} onChange={setAccepted} />
          {!valid && (
            <p className="error">Enter a whole number from 0 to {state.totalCollected.toString()}.</p>
          )}
          {valid && <SplitTable rows={rows} currency={t.currency} />}
          <div className="actions-row">
            <button
              className="go"
              disabled={busy || !valid}
              onClick={() =>
                run(() =>
                  prepareSettle(me, o, units!, [buyer, ...approvers], settleSummary(o, units!, rows)),
                )
              }
            >
              Settle with {valid ? units!.toString() : "these"} units accepted
            </button>
            <span className="fine">
              You and the co-op's board ({joinNames(approvers.map((a) => a.label)) || "its approvers"}) sign.
            </span>
          </div>
          {status}
        </section>
      )}

      {state.totalCollected === 0n && (
        <section className="section">
          <h2>Cancel and get your deposit back</h2>
          <p>
            {afterDeadline
              ? "The deadline has passed with nothing collected, so you can take everything back on your own."
              : "Nothing has been collected yet. You can cancel with the co-op board's agreement; after the deadline you can do it alone."}
          </p>
          <div className="actions-row">
            <button
              disabled={busy}
              onClick={() => run(() => prepareRefund(me, o, afterDeadline ? [buyer] : [buyer, ...approvers]))}
            >
              {afterDeadline ? "Refund me now" : "Ask the board to cancel and refund me"}
            </button>
          </div>
          {shortfall === 0n && status}
        </section>
      )}
    </>
  );
}

function CoopActions({ me, o, approvers, names, onDone, needed }: ActionProps) {
  const t = o.terms;
  const live = o.live!;
  const state = live.state;
  const waitingDeposit = state.totalCollected === 0n && live.amount < needed;
  const remaining = t.maxUnits - state.totalCollected;
  const [farmerIx, setFarmerIx] = useState(0);
  const [units, setUnits] = useState("10");
  const [accepted, setAccepted] = useState(state.totalCollected.toString());
  const [route, setRoute] = useState<"board" | "buyer">("board");
  const collect = useAction(me, onDone);
  const dispute = useAction(me, onDone);
  const canPay = me.address === t.coopAddress;
  const n = parseUnits(units);
  const okUnits = n !== undefined && n > 0n && n <= remaining;
  const name = farmerLabel(names, farmerIx);
  const advance = okUnits ? advanceFor(t, n!) : 0n;
  const advanceLine =
    t.advancePct === 0
      ? `Nothing is paid at the gate: ${name} is paid in full at settlement.`
      : `${name} is paid ${formatAmount(advance, t.currency)} at the gate now.`;
  const acc = parseUnits(accepted);
  const accOk = acc !== undefined && acc <= state.totalCollected;
  const rows = accOk ? settlementPreviewRows(t, state, acc!, live.amount, names) : [];
  const arbiter = { keyHash: t.arbiter, label: "Arbiter" };
  const buyer = { keyHash: t.buyer, label: "Buyer" };
  const soloCollect = [t.farmers[farmerIx]?.pkh, t.collector, ...approvers.map((a) => a.keyHash)].every(
    (k) => k === me.keyHash,
  );

  if (waitingDeposit) {
    return (
      <section className="section">
        <h2>Waiting for the buyer's deposit</h2>
        <p>
          The order is open. Once the buyer deposits {formatAmount(needed - live.amount, t.currency)} more, you can
          record deliveries at the farm gate here.
        </p>
      </section>
    );
  }

  return (
    <>
      <section className="section">
        <h2>Record a delivery</h2>
        {remaining === 0n ? (
          <p>All {t.maxUnits.toString()} units have been collected. The buyer settles next.</p>
        ) : (
          <>
            <p>
              Write the receipt as the farmer hands over their produce. You and {name} both sign it, with the board's
              approval, and the advance is paid straight to the farmer.
            </p>
            {!canPay && (
              <p className="warn">
                Collections are paid for from the co-op's address, {short(t.coopAddress)}. Connect that wallet to
                record a delivery.
              </p>
            )}
            <div className="fields">
              <label>
                Farmer
                <select value={farmerIx} onChange={(e) => setFarmerIx(Number(e.target.value))}>
                  {t.farmers.map((_, i) => (
                    <option key={i} value={i}>
                      {farmerLabel(names, i)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Units delivered
                <input inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} />
                <span className="help">
                  {remaining.toString()} × {t.unit} still to collect.
                </span>
              </label>
            </div>
            {okUnits ? (
              <p className="tradeoff">{advanceLine}</p>
            ) : (
              <p className="error">Enter a whole number from 1 to {remaining.toString()}.</p>
            )}
            <div className="actions-row">
              <button
                className="go"
                disabled={collect.busy || !okUnits || !canPay}
                onClick={() =>
                  collect.run(async () => ({
                    ...(await prepareCollect(me, o, farmerIx, n!, approvers, name, advanceLine)),
                    farmerNames: names.length ? names : undefined,
                  }))
                }
              >
                Write and sign the receipt
              </button>
              <span className="fine">
                {soloCollect
                  ? "Only your signature is needed, so it is recorded straight away."
                  : `Then send the link to ${name} and the board to sign.`}
              </span>
            </div>
            {collect.status}
          </>
        )}
      </section>

      {state.totalCollected > 0n && (
        <section className="section">
          <details className="more">
            <summary>If the buyer and the co-op disagree</summary>
            <p>
              The arbiter decides how many units are accepted, and signs the settlement with either the board or the
              buyer.
            </p>
            <AcceptedInput value={accepted} max={state.totalCollected} unit={t.unit} onChange={setAccepted} />
            <label className="narrow">
              The arbiter signs with
              <select value={route} onChange={(e) => setRoute(e.target.value as "board" | "buyer")}>
                <option value="board">The co-op's board</option>
                <option value="buyer">The buyer</option>
              </select>
            </label>
            {accOk && <SplitTable rows={rows} currency={t.currency} />}
            <div className="actions-row">
              <button
                disabled={dispute.busy || !accOk}
                onClick={() =>
                  dispute.run(() =>
                    prepareSettle(
                      me,
                      o,
                      acc!,
                      route === "board" ? [arbiter, ...approvers] : [arbiter, buyer],
                      settleSummary(o, acc!, rows),
                    ),
                  )
                }
              >
                Send the settlement to the arbiter
              </button>
            </div>
            {dispute.status}
          </details>
        </section>
      )}
    </>
  );
}

function FarmerNote({ me, o, names }: { me: Connected; o: LoadedOrder; names: string[] }) {
  const t = o.terms;
  const mine = t.farmers.map((f, i) => ({ f, i })).filter(({ f }) => f.pkh === me.keyHash);
  if (mine.length === 0) {
    return <p className="warn">Your wallet is not one of this order's farmers.</p>;
  }
  const label = joinNames(mine.map(({ i }) => farmerLabel(names, i)));
  return (
    <section className="section">
      <h2>Your part</h2>
      <p>
        You are on this order as {label}. Each time you deliver, the collector writes a receipt and sends you a link:
        open it, check the amount, and sign.{" "}
        {t.advancePct === 0
          ? "You are paid in full when the buyer settles."
          : `You are paid ${formatAmount(advanceFor(t, 1n), t.currency)} per unit at the gate, and the rest when the buyer settles.`}
      </p>
    </section>
  );
}
