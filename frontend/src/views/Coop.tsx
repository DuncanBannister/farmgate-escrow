// The co-op: its board, the orders it runs, the proposals it has sent, and
// the form for drafting a new order.
import { useMemo, useState } from "react";
import { advanceFor } from "farmgate-escrow-off-chain";

import { ApprovalList } from "../components/ApprovalList";
import { Problem, TxLink, Working } from "../components/Bits";
import { CopyLink } from "../components/CopyLink";
import { OrderRows, cap } from "../components/OrderRows";
import { type Connected, NETWORK, readBoard } from "../lib/chain";
import { type DraftForm, FEE_BPS, PLATFORM_FEE_ADDRESS, currencyOf, opensProposal, proposalFrom, termsFrom } from "../lib/draft";
import { launchCoop } from "../lib/flows";
import { TEST_DOLLAR } from "../lib/testDollars";
import { keyFrom, short, toBaseUnits } from "../lib/input";
import { type Proposal, decode, encode, linkTo } from "../lib/links";
import { useMyOrders } from "../lib/orders";
import { formatAdvanceTradeoff, formatAmount, formatWhen, orderSummary } from "../lib/present";
import { plainError } from "../lib/status";
import { type SavedCoop, forgetProposal, loadCoop, loadProposals, rememberProposal, saveCoop } from "../lib/store";

// ------------------------------------------------------------------ home

export function CoopHome({ me }: { me: Connected }) {
  const [coop, setCoop] = useState<SavedCoop | null>(loadCoop);
  const [refresh, setRefresh] = useState(0);
  const { orders, error } = useMyOrders(me, "coop", coop?.settingsPolicy, refresh);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{coop?.name || "Your co-op"}</h1>
          <p>Draft orders for buyers, record deliveries at the farm gate, and approve payouts with your board.</p>
        </div>
        {coop && (
          <a className="button go" href="#/coop/draft">
            Draft an order
          </a>
        )}
      </div>

      {!coop && <SetUpCoop me={me} found={orders ?? []} onSaved={setCoop} />}

      {coop && (
        <>
          <ApprovalList
            me={me}
            role="coop"
            heading="Approvals in progress"
            empty="Nothing waiting. Deliveries you record and payouts you prepare stay here until everyone has signed."
          />
          <section className="section">
            <h2>Orders</h2>
            <OrderRows
              orders={orders}
              error={error}
              role="coop"
              onRetry={() => setRefresh((r) => r + 1)}
              next={(o) =>
                o.stage === "deposit"
                  ? "Next: the buyer deposits the order's value."
                  : o.stage === "collecting"
                    ? "Next: record deliveries as farmers bring produce in."
                    : undefined
              }
              empty={
                <>
                  <p>No orders yet. Draft one and send the proposal to your buyer; it appears here once they pre-finance it.</p>
                  <a className="button go" href="#/coop/draft">
                    Draft an order
                  </a>
                </>
              }
            />
          </section>
          <SentProposals orders={orders?.map((o) => o.terms) ?? []} />
          <Board coop={coop} me={me} onSaved={setCoop} />
        </>
      )}
    </>
  );
}

function SentProposals(props: { orders: Array<ReturnType<typeof termsFrom>> }) {
  const [tick, setTick] = useState(0);
  const list = useMemo(() => {
    void tick;
    return Object.entries(loadProposals())
      .filter(([, v]) => !v.by || v.by.includes("coop"))
      .map(([code, v]) => {
        try {
          return { code, saved: v, p: decode<Proposal>(code) };
        } catch {
          return undefined;
        }
      })
      .filter((x) => x !== undefined)
      .sort((a, b) => b.saved.at - a.saved.at);
  }, [tick]);
  if (list.length === 0) return null;
  return (
    <section className="section">
      <h2>Proposals you have sent</h2>
      <ul className="rows">
        {list.map(({ code, saved, p }) => {
          const opened = props.orders.some((t) => opensProposal(t, p));
          return (
            <li key={code}>
              <div>
                <span className="title">{cap(saved.title)}</span>
                <p className="row-meta quiet">
                  {opened
                    ? "The buyer has pre-financed this: it is in your orders."
                    : `Drafted ${formatWhen(saved.at)}. Waiting for the buyer to open it.`}
                </p>
                {!opened && <CopyLink url={linkTo(`buyer/review/${code}`)} label={`Proposal link ${saved.at}`} />}
              </div>
              <div className="row-fig">
                <button
                  className="link"
                  onClick={() => {
                    forgetProposal(code);
                    setTick((t) => t + 1);
                  }}
                >
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Board(props: { coop: SavedCoop; me: Connected; onSaved: (c: SavedCoop) => void }) {
  const c = props.coop;
  return (
    <section className="section">
      <h2>Your board</h2>
      <p>
        {c.threshold} of {c.board.length} board member{c.board.length === 1 ? "" : "s"} approve each order and every
        payout.
        {c.threshold < c.board.length &&
          ` Farmgate asks the first ${c.threshold === 1 ? "member" : `${c.threshold} members`} on this list.`}
      </p>
      <ul className="people">
        {c.board.map((b, i) => (
          <li key={b.keyHash}>
            <strong>{b.label}</strong>
            <span className="hash" title={b.keyHash}>
              {short(b.keyHash)}
            </span>
            {b.keyHash === props.me.keyHash && <span className="you">You</span>}
            {i < c.threshold && <span className="fine">Approves orders</span>}
          </li>
        ))}
      </ul>
      <details className="more">
        <summary>Start a different co-op</summary>
        <p className="quiet">
          This sets up a new board on Cardano. Orders already open keep the board they were opened with.
        </p>
        <LaunchForm me={props.me} onSaved={props.onSaved} />
      </details>
    </section>
  );
}

// ---------------------------------------------------------------- set up

function SetUpCoop(props: {
  me: Connected;
  found: Array<{ terms: { settingsPolicy: string; settingsTokenName: string } }>;
  onSaved: (c: SavedCoop) => void;
}) {
  const policies = [...new Map(props.found.map((o) => [o.terms.settingsPolicy, o.terms])).values()];
  return (
    <>
      {policies.length > 0 && <Recover me={props.me} found={policies[0]!} onSaved={props.onSaved} />}
      <section className="section">
        <h2>{policies.length ? "Or set up a new co-op" : "Set up your co-op"}</h2>
        <p>
          Your board approves every order and every payout. Add each member's wallet address and choose how many must
          sign. To try Farmgate on your own, keep just your address and one signature.
        </p>
        <LaunchForm me={props.me} onSaved={props.onSaved} />
      </section>
    </>
  );
}

function Recover(props: {
  me: Connected;
  found: { settingsPolicy: string; settingsTokenName: string };
  onSaved: (c: SavedCoop) => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const board = await readBoard(props.found.settingsPolicy, props.found.settingsTokenName);
      if (!board) throw new Error("Your co-op's board could not be read from Cardano. Try again in a minute.");
      const coop: SavedCoop = {
        name: name.trim() || "My co-op",
        settingsPolicy: props.found.settingsPolicy,
        settingsTokenName: props.found.settingsTokenName,
        board: board.members.map((keyHash, i) => ({
          keyHash,
          label: `Board member ${i + 1}`,
        })),
        threshold: board.threshold,
      };
      saveCoop(coop);
      props.onSaved(coop);
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="section">
      <div className="note">
        <h2>We found your co-op on Cardano</h2>
        <p>
          Your wallet runs orders for a co-op that is not saved in this browser yet. Save it here to draft orders and
          approve payouts.
        </p>
        <label>
          Co-op name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Kiambu Growers Co-op" />
        </label>
        <button className="go" disabled={busy} onClick={save}>
          Save my co-op to this browser
        </button>
        <Problem text={error} />
      </div>
    </section>
  );
}

function LaunchForm(props: { me: Connected; onSaved: (c: SavedCoop) => void }) {
  const [name, setName] = useState("");
  const [members, setMembers] = useState([{ name: "", address: props.me.address }]);
  const [threshold, setThreshold] = useState(1);
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);

  const launch = async () => {
    setBusy(true);
    setError("");
    try {
      if (!name.trim()) throw new Error("Give your co-op a name, so people recognise it on proposals.");
      const board = members.map((m, i) => {
        try {
          return { label: m.name.trim() || `Board member ${i + 1}`, keyHash: keyFrom(m.address) };
        } catch {
          throw new Error(`${m.name.trim() || `Board member ${i + 1}`}'s address is not a Cardano address.`);
        }
      });
      if (threshold < 1 || threshold > board.length) {
        throw new Error(`Signatures needed must be between 1 and ${board.length}.`);
      }
      const r = await launchCoop(props.me, { board: board.map((b) => b.keyHash), threshold }, setLog);
      const coop: SavedCoop = {
        name: name.trim(),
        settingsPolicy: r.settingsPolicy,
        settingsTokenName: r.settingsTokenName,
        board,
        threshold,
      };
      saveCoop(coop);
      setDone(r.txHash);
      props.onSaved(coop);
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
      setLog("");
    }
  };

  return (
    <div className="launch">
      <label>
        Co-op name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Kiambu Growers Co-op" />
      </label>
      <People
        legend="Board members"
        people={members}
        onChange={setMembers}
        addLabel="Add a board member"
        namePlaceholder="Member's name"
      />
      <label className="narrow">
        Signatures needed to approve
        <input
          type="number"
          min={1}
          max={members.length}
          value={threshold}
          onChange={(e) => setThreshold(Number(e.target.value))}
        />
        <span className="help">
          {threshold} of {members.length} must sign each order and payout.
        </span>
      </label>
      <div className="actions-row">
        <button className="go" disabled={busy} onClick={launch}>
          Set up the co-op on Cardano
        </button>
        <span className="fine">One transaction, signed by your wallet.</span>
      </div>
      <Working text={log} />
      <Problem text={error} />
      {done && (
        <p className="note">
          Your co-op is set up. <TxLink hash={done}>See it on the explorer</TxLink>
        </p>
      )}
    </div>
  );
}

/** Rows of name and address, for farmers and board members. */
function People(props: {
  legend: string;
  people: Array<{ name: string; address: string }>;
  onChange: (p: Array<{ name: string; address: string }>) => void;
  addLabel: string;
  namePlaceholder: string;
}) {
  const set = (i: number, k: "name" | "address", v: string) =>
    props.onChange(props.people.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  return (
    <fieldset className="people-edit">
      <legend>{props.legend}</legend>
      {props.people.map((p, i) => (
        <div className="person" key={i}>
          <label>
            <span className="sr-only">
              {props.legend} {i + 1} name
            </span>
            <input value={p.name} placeholder={props.namePlaceholder} onChange={(e) => set(i, "name", e.target.value)} />
          </label>
          <label className="grow">
            <span className="sr-only">
              {props.legend} {i + 1} wallet address
            </span>
            <input
              value={p.address}
              placeholder="Wallet address, addr_test1…"
              onChange={(e) => set(i, "address", e.target.value)}
            />
          </label>
          {props.people.length > 1 && (
            <button className="link" onClick={() => props.onChange(props.people.filter((_, j) => j !== i))}>
              Remove
            </button>
          )}
        </div>
      ))}
      <button className="link" onClick={() => props.onChange([...props.people, { name: "", address: "" }])}>
        {props.addLabel}
      </button>
    </fieldset>
  );
}

// ----------------------------------------------------------------- draft

const PRESETS = [
  { pct: 0, title: "0%", line: "Pay after sale" },
  { pct: 30, title: "30%", line: "Some cash at the gate" },
  { pct: 50, title: "50%", line: "Half at the gate" },
];

/** A datetime-local value, in local time, a week from now. */
function inAWeek() {
  const d = new Date(Date.now() + 7 * 86_400_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

export function DraftOrder({ me }: { me: Connected }) {
  const coop = loadCoop();
  const [f, setF] = useState<DraftForm>({
    product: "Green coffee",
    unit: "60 kg bag",
    currency: "ada",
    tokenPolicy: "",
    tokenName: "USDM",
    buyerPrice: "10",
    farmerPrice: "8",
    maxUnits: "100",
    advancePct: 50,
    deadline: inAWeek(),
    farmers: [{ name: "", address: me.address }],
    collector: me.address,
    arbiter: me.address,
    coopAddress: me.address,
  });
  const [custom, setCustom] = useState(false);
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ code: string; p: Proposal } | null>(null);
  const set = (k: keyof DraftForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  // Live figures for the advance block, from whatever is valid so far.
  const live = useMemo(() => {
    try {
      const currency = currencyOf(f);
      const buyer = toBaseUnits(f.buyerPrice);
      const farmer = toBaseUnits(f.farmerPrice);
      const max = /^\d+$/.test(f.maxUnits.trim()) ? BigInt(f.maxUnits.trim()) : 0n;
      const t = { farmerPricePerUnit: farmer, advancePct: f.advancePct, maxUnits: max, currency };
      return {
        tradeoff: formatAdvanceTradeoff(t as Parameters<typeof formatAdvanceTradeoff>[0]),
        margin: buyer - farmer - (buyer * BigInt(FEE_BPS)) / 10_000n,
        perUnit: advanceFor(t as Parameters<typeof advanceFor>[0], 1n),
        currency,
      };
    } catch {
      return undefined;
    }
  }, [f]);

  const summary = useMemo(() => {
    if (!coop) return undefined;
    try {
      const p = proposalFrom(f, coop);
      return orderSummary(termsFrom(p, { keyHash: "", address: "" }, { txHash: "", outputIndex: 0 }));
    } catch {
      return undefined;
    }
  }, [f, coop]);

  if (!coop) {
    return (
      <section className="approve">
        <h1>Set up your co-op first</h1>
        <p className="lede">Every order is approved by your co-op's board, so Farmgate needs to know who is on it.</p>
        <a className="button go" href="#/coop">
          Set up the co-op
        </a>
      </section>
    );
  }

  const create = () => {
    setError("");
    try {
      const p = proposalFrom(f, coop);
      const code = encode(p);
      rememberProposal(code, `${p.product}, up to ${p.maxUnits} × ${p.unit}`, "coop");
      setMade({ code, p });
      window.scrollTo(0, 0);
    } catch (e) {
      setError(plainError(e));
    }
  };

  if (made) {
    const url = linkTo(`buyer/review/${made.code}`);
    return (
      <section className="approve">
        <h1>Your proposal is ready to send</h1>
        <p className="lede">
          Send this link to your buyer by email or message. They open it, read the terms, and pre-finance the order
          from their wallet.
        </p>
        <CopyLink url={url} label="Proposal link" />
        <p className="quiet">
          It is also kept on your co-op page. Once the buyer pre-finances it, the order appears under your orders.
        </p>
        <div className="actions-row">
          <a className="button" href={`#/buyer/review/${made.code}`}>
            Open it as the buyer
          </a>
          <a className="button" href="#/coop">
            Back to my co-op
          </a>
          <button className="link" onClick={() => setMade(null)}>
            Change the terms
          </button>
        </div>
      </section>
    );
  }

  const approvers = coop.board.slice(0, coop.threshold).map((b) => b.label);
  const allMine = [f.collector, f.arbiter, f.coopAddress].every((a) => a.trim() === me.address);

  return (
    <div className="draft">
      <div className="page-head">
        <div>
          <h1>Draft an order</h1>
          <p>Set the terms and send them to your buyer. Nothing is on Cardano until the buyer pre-finances it.</p>
        </div>
      </div>

      <section className="section">
        <h2>What is being bought</h2>
        <div className="fields">
          <label>
            Produce
            <input value={f.product} onChange={set("product")} placeholder="Green coffee" />
          </label>
          <label>
            One unit is
            <input value={f.unit} onChange={set("unit")} placeholder="60 kg bag" />
          </label>
          <label>
            Most units
            <input inputMode="numeric" value={f.maxUnits} onChange={set("maxUnits")} />
            <span className="help">The buyer pre-finances this many.</span>
          </label>
        </div>
        <div className="fields">
          <label>
            Paid in
            <select value={f.currency} onChange={set("currency")}>
              <option value="ada">ADA</option>
              <option value="token">A token, such as a stablecoin</option>
            </select>
          </label>
          {f.currency === "token" && (
            <>
              <label>
                Token name
                <input value={f.tokenName} onChange={set("tokenName")} />
              </label>
              <label>
                Token policy id
                <input value={f.tokenPolicy} onChange={set("tokenPolicy")} placeholder="56 characters, 0–9 and a–f" />
              </label>
              {NETWORK !== "mainnet" && (
                <p className="fine">
                  <button
                    type="button"
                    className="link"
                    onClick={() => setF({ ...f, tokenName: "tUSD", tokenPolicy: TEST_DOLLAR.policy })}
                  >
                    Use Farmgate test dollars (tUSD)
                  </button>{" "}
                  The buyer can get some on their Buyer page.
                </p>
              )}
            </>
          )}
        </div>
        <div className="fields">
          <label>
            Buyer pays per unit
            <input inputMode="decimal" value={f.buyerPrice} onChange={set("buyerPrice")} />
          </label>
          <label>
            Farmers get per unit
            <input inputMode="decimal" value={f.farmerPrice} onChange={set("farmerPrice")} />
          </label>
          <div className="figure">
            <span className="fine">Co-op keeps per unit, after the 1% fee</span>
            <strong className={live && live.margin < 0n ? "num bad" : "num"}>
              {live ? formatAmount(live.margin < 0n ? 0n : live.margin, live.currency) : "Enter both prices"}
            </strong>
            {live && live.margin < 0n && <span className="bad">The farmer price is too high for the buyer price.</span>}
          </div>
        </div>
      </section>

      <section className="advance" aria-labelledby="advance-h">
        <h3 id="advance-h">Advance at the farm gate</h3>
        <p className="quiet">
          How much of the farmer price is paid the moment produce is collected. The rest is paid when the buyer
          settles.
        </p>
        <div className="presets" role="group" aria-label="Advance">
          {PRESETS.map((p) => (
            <button
              key={p.pct}
              className="preset"
              aria-pressed={!custom && f.advancePct === p.pct}
              onClick={() => {
                setCustom(false);
                setF({ ...f, advancePct: p.pct });
              }}
            >
              <strong>{p.title}</strong>
              <span>{p.line}</span>
            </button>
          ))}
          <button className="preset" aria-pressed={custom} onClick={() => setCustom(true)}>
            <strong>{custom ? `${f.advancePct}%` : "Custom"}</strong>
            <span>Your own figure</span>
          </button>
          {custom && (
            <label className="custom-pct">
              <span className="sr-only">Custom advance percentage</span>
              <input
                type="number"
                min={0}
                max={100}
                autoFocus
                value={f.advancePct}
                onChange={(e) => setF({ ...f, advancePct: Math.max(0, Math.min(100, Math.round(Number(e.target.value)))) })}
              />
              %
            </label>
          )}
        </div>
        <p className="tradeoff" aria-live="polite">
          {live ? live.tradeoff : "Enter the prices above to see what farmers get at the gate."}
        </p>
      </section>

      <section className="section">
        <h2>Farmers</h2>
        <p className="quiet">
          Each farmer signs their own receipt at the gate, and is paid to this address. Names stay in Farmgate links;
          only addresses go on Cardano.
        </p>
        <People
          legend="Farmers"
          people={f.farmers}
          onChange={(farmers) => setF({ ...f, farmers })}
          addLabel="Add a farmer"
          namePlaceholder="Farmer's name"
        />
      </section>

      <section className="section">
        <h2>Who else is involved</h2>
        {allMine && (
          <p className="note">
            These all start as your wallet, so you can try every step yourself. Change them for a real order.
          </p>
        )}
        <div className="fields two">
          <label>
            Collector
            <input value={f.collector} onChange={set("collector")} />
            <span className="help">Signs each receipt at the farm gate with the farmer.</span>
          </label>
          <label>
            Co-op address
            <input value={f.coopAddress} onChange={set("coopAddress")} />
            <span className="help">Receives the co-op's share. Collections are paid for from this wallet.</span>
          </label>
          <label>
            Arbiter
            <input value={f.arbiter} onChange={set("arbiter")} />
            <span className="help">Decides the accepted amount if the buyer and co-op disagree.</span>
          </label>
          <div className="locked">
            <span>Farmgate fee</span>
            <strong>1% of the accepted value, paid at settlement</strong>
            <span className="help">
              {PLATFORM_FEE_ADDRESS
                ? "Paid to Farmgate automatically. Nothing is charged if the order is cancelled."
                : "Farmgate's fee address isn't set. Add FEE_ADDRESS to .env at the project root."}
            </span>
          </div>
        </div>
        <p className="quiet">
          Your board approves this order: {approvers.join(", ")} sign{approvers.length === 1 ? "s" : ""} for the co-op.
        </p>
      </section>

      <section className="section">
        <h2>Deadline</h2>
        <div className="fields">
          <label>
            Collect and settle by, in your local time
            <input type="datetime-local" value={f.deadline} onChange={set("deadline")} />
            <span className="help">If nothing is collected by then, the buyer can take their money back alone.</span>
          </label>
        </div>
      </section>

      <section className="section send">
        {summary && <p className="lede">{summary}</p>}
        <div className="actions-row">
          <button className="go" onClick={create}>
            Create the proposal link
          </button>
          <span className="fine">You send it to the buyer yourself. Nothing is signed yet.</span>
        </div>
        <Problem text={error} />
      </section>
    </div>
  );
}
