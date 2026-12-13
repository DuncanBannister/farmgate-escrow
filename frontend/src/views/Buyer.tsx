// The buyer: their orders, proposals co-ops have sent them, and the review
// page where a proposal becomes a pre-financed order.
import { useEffect, useMemo, useState } from "react";
import { WALLET_BASE_LOVELACE, advanceFor, isAda } from "farmgate-escrow-off-chain";

import { ApprovalList } from "../components/ApprovalList";
import { Problem, TxLink, Working } from "../components/Bits";
import { Escrow } from "../components/Escrow";
import { OrderRows, cap } from "../components/OrderRows";
import { type Connected, NETWORK, findSettings, provider } from "../lib/chain";
import { feeProblem, opensProposal, termsFrom } from "../lib/draft";
import { getTestDollars, prepareOpen } from "../lib/flows";
import { TEST_DOLLAR } from "../lib/testDollars";
import { approveRoute, startApproval } from "../lib/handoff";
import { type Proposal, decode } from "../lib/links";
import { useMyOrders } from "../lib/orders";
import { formatAdvanceTradeoff, formatAmount, formatWhen, joinNames, orderSummary } from "../lib/present";
import { plainError } from "../lib/status";
import { loadProposals, rememberProposal } from "../lib/store";

export function BuyerHome({ me }: { me: Connected }) {
  const [refresh, setRefresh] = useState(0);
  const { orders, error } = useMyOrders(me, "buyer", undefined, refresh);
  const proposals = useMemo(
    () =>
      Object.entries(loadProposals())
        .filter(([, v]) => !v.by || v.by.includes("buyer"))
        .map(([code, v]) => {
          try {
            return { code, saved: v, p: decode<Proposal>(code) };
          } catch {
            return undefined;
          }
        })
        .filter((x) => x !== undefined)
        .filter((x) => !(orders ?? []).some((o) => opensProposal(o.terms, x.p)))
        .sort((a, b) => b.saved.at - a.saved.at),
    [orders],
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your purchases</h1>
          <p>Orders you pre-finance, deliveries to confirm, and approvals waiting for your signature.</p>
        </div>
      </div>
      <ApprovalList
        me={me}
        role="buyer"
        empty="Nothing waiting. Anything you sign that needs the co-op's board too stays here until it is done."
      />
      {proposals.length > 0 && (
        <section className="section">
          <h2>Proposals to review</h2>
          <ul className="rows">
            {proposals.map(({ code, saved, p }) => (
              <li key={code}>
                <div>
                  <a className="title" href={`#/buyer/review/${code}`}>
                    {cap(saved.title)}
                  </a>
                  <p className="row-meta quiet">
                    From {p.coopName}. Deadline {formatWhen(p.deadline)}.
                  </p>
                </div>
                <div className="row-fig">
                  <a className="button" href={`#/buyer/review/${code}`}>
                    Review the terms
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="section">
        <h2>Orders</h2>
        <OrderRows
          orders={orders}
          error={error}
          role="buyer"
          onRetry={() => setRefresh((r) => r + 1)}
          next={(o) =>
            o.stage === "deposit"
              ? "Next: deposit the order's value so collection can start."
              : o.stage === "collecting"
                ? "When everything has arrived, confirm what you accept and settle."
                : undefined
          }
          empty={
            <p>
              No orders yet. When a co-op sends you a proposal link, open it to review the terms and pre-finance the
              order. It will appear here, on any device you connect this wallet.
            </p>
          }
        />
      </section>
      {NETWORK !== "mainnet" && <TestDollars me={me} />}
    </>
  );
}

/** On test networks: mint worthless test dollars, to try an order priced in a stablecoin. */
function TestDollars({ me }: { me: Connected }) {
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const get = async () => {
    setBusy(true);
    setError("");
    setDone("");
    try {
      setDone(await getTestDollars(me, setLog));
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
      setLog("");
    }
  };
  return (
    <section className="section">
      <h2>Test dollars</h2>
      <p className="quiet">
        To try an order priced in a stablecoin on {NETWORK}, get 10,000 Farmgate test dollars (tUSD). They are worth
        nothing and anyone can mint them. Token policy id <span className="hash">{TEST_DOLLAR.policy}</span>.
      </p>
      <div className="actions-row">
        <button disabled={busy} onClick={get}>
          Get 10,000 test dollars
        </button>
        <span className="fine">One signature. Your wallet also sends about 1.2 ADA along with the tokens.</span>
      </div>
      <Working text={log} />
      <Problem text={error} />
      {done && (
        <p className="note">
          10,000 tUSD are on their way to your wallet. <TxLink hash={done} />
        </p>
      )}
    </section>
  );
}

// ----------------------------------------------------------------- review

export function ReviewProposal({ me, code }: { me: Connected; code: string }) {
  const p = useMemo(() => {
    try {
      return decode<Proposal>(code);
    } catch {
      return null;
    }
  }, [code]);
  const { orders } = useMyOrders(me, "buyer");
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (p) rememberProposal(code, `${p.product}, up to ${p.maxUnits} × ${p.unit}`, "buyer");
  }, [code, p]);

  if (!p || p.v !== 1) {
    return (
      <section className="approve">
        <h1>This proposal link is incomplete</h1>
        <p className="lede">
          Part of the link is missing, often because it was cut short when it was copied. Ask the co-op to send it
          again.
        </p>
        <a className="button" href="#/buyer">
          Go to my purchases
        </a>
      </section>
    );
  }

  const t = termsFrom(p, me, { txHash: "", outputIndex: 0 });
  const money = (n: bigint) => formatAmount(n, p.currency);
  const value = p.maxUnits * p.buyerPricePerUnit;
  const extraAda = isAda(p.currency) ? WALLET_BASE_LOVELACE : 0n;
  const atRisk = advanceFor(t, p.maxUnits);
  const opened = orders?.find((o) => opensProposal(o.terms, p));
  const late = Date.now() > p.deadline - 3_600_000;
  const farmerNames = p.farmers.map((f) => f.name);
  const badFee = feeProblem(p);

  const preFinance = async () => {
    setBusy(true);
    setError("");
    try {
      setLog("Finding the co-op's settings on Cardano");
      const settingsUtxo = await findSettings(p.settingsPolicy, p.settingsTokenName);
      if (!settingsUtxo) {
        throw new Error("The co-op's board could not be found on Cardano. Ask the co-op to check its set-up.");
      }
      const seed = (await provider.fetchAddressUTxOs(me.address)).find(
        (u) => !u.output.scriptRef && u.output.amount.length === 1,
      );
      if (!seed) {
        throw new Error("Your wallet needs some ADA on its own (not only tokens) to open an order. Add ADA and try again.");
      }
      const terms = termsFrom(p, me, seed.input);
      const board = p.approvers.map((a) => ({ keyHash: a.keyHash, label: a.name }));
      const summary = [
        `${p.coopName} and the buyer agree: ${orderSummary(terms)}`,
        formatAdvanceTradeoff(terms),
        `Nothing is paid yet. Next, the buyer deposits ${money(value)} into escrow.`,
      ];
      const pending = { ...(await prepareOpen(me, terms, seed, settingsUtxo, board, summary, setLog)), farmerNames };
      const r = await startApproval(me, pending, setLog);
      window.location.hash = "submitted" in r ? `#/buyer/order/${r.submitted}` : `#/${approveRoute(r.pending)}`;
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
      setLog("");
    }
  };

  return (
    <div className="order">
      <div>
        <h1>{p.coopName} proposes an order</h1>
        <p className="lede">{orderSummary(t)}</p>
        <p className="tradeoff">{formatAdvanceTradeoff(t)}</p>

        {opened && (
          <p className="note">
            You have already pre-financed this order.{" "}
            <a href={`#/buyer/order/${opened.openTx}`}>Go to the order</a>
          </p>
        )}

        <section className="section">
          <h2>What happens when you pre-finance</h2>
          <ol className="steps">
            <li>Your wallet puts the order's rules on Cardano. You sign twice; it costs a few ADA in fees.</li>
            <li>
              You and the co-op's board ({joinNames(p.approvers.map((a) => a.name))}) sign the order open.
              {p.approvers.some((a) => a.keyHash !== me.keyHash) && " You get a link to send to them."}
            </li>
            <li>You deposit {money(value)} into escrow. It stays there until settlement, except advances.</li>
            <li>
              {p.advancePct === 0
                ? "Farmers deliver at the farm gate; nothing is paid out until you settle."
                : `Farmers are paid ${money(advanceFor(t, 1n))} per unit at the gate as they deliver.`}
            </li>
            <li>You confirm how many units you accept, and settlement pays everyone the rest.</li>
          </ol>
        </section>

        <section className="section">
          <h2>Who is involved</h2>
          <ul className="people">
            {p.farmers.map((f) => (
              <li key={f.keyHash + f.name}>
                <strong>{f.name}</strong>
                <span className="fine">Farmer, paid at the gate and at settlement</span>
              </li>
            ))}
            <li>
              <strong>{p.coopName}</strong>
              <span className="fine">Co-op: collects the produce and keeps the margin</span>
            </li>
            <li>
              <strong>{joinNames(p.approvers.map((a) => a.name))}</strong>
              <span className="fine">Co-op board: approves the order and payouts</span>
            </li>
            <li>
              <strong>Arbiter</strong>
              <span className="fine">Decides the accepted amount if you and the co-op disagree</span>
            </li>
            <li>
              <strong>Farmgate</strong>
              <span className="fine">Platform fee: 1% of the accepted value, paid at settlement</span>
            </li>
          </ul>
        </section>

        <section className="section">
          {badFee ? (
            <p className="warn">{badFee}</p>
          ) : late ? (
            <p className="warn">
              This proposal's deadline is too close or has passed. Ask {p.coopName} for a new one.
            </p>
          ) : (
            <div className="actions-row">
              <button className="go" disabled={busy || !!opened} onClick={preFinance}>
                Pre-finance this order
              </button>
              <span className="fine">You review each signature in your wallet before anything is sent.</span>
            </div>
          )}
          <Working text={log} />
          <Problem text={error} />
        </section>
      </div>

      <Escrow
        label="You deposit"
        big={money(value)}
        sub={extraAda > 0n ? `Plus ${formatAmount(extraAda, p.currency)} held with the order and returned to you` : undefined}
        rows={[
          { label: "Price per unit", value: money(p.buyerPricePerUnit) },
          { label: "Paid at the gate per unit", value: money(advanceFor(t, 1n)), risk: p.advancePct > 0 },
          { label: "Most you can lose", value: atRisk === 0n ? "Nothing" : money(atRisk), risk: atRisk > 0n },
          { label: "Deadline", value: formatWhen(p.deadline) },
        ]}
      >
        <p className="fine">
          If nothing is collected by the deadline, you can take your deposit back on your own.
        </p>
      </Escrow>
    </div>
  );
}
