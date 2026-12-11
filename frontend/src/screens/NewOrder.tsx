// Open an order. The advance setting is the headline control: how much of the
// farmer price is paid at the farm gate, against how much of the buyer's
// pre-finance is at risk.
import { useMemo, useState } from "react";
import { stringToHex } from "@meshsdk/core";
import { ADA, type Currency, type OrderTerms } from "farmgate-escrow-off-chain";

import { type Connected, findSettings, provider } from "../lib/chain";
import { type Pending, prepareOpen } from "../lib/flows";
import { keyFrom, lines, toBaseUnits } from "../lib/input";
import { formatAdvanceTradeoff, orderSummary } from "../lib/present";
import { loadCoop } from "../lib/store";

const PRESETS = [0, 30, 50];
const inAWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 16);

export function NewOrder(props: { me: Connected; onPending: (p: Pending, title: string) => void }) {
  const coop = loadCoop();
  const me = props.me.address;
  const [f, setF] = useState({
    product: "green coffee",
    unit: "60 kg bag",
    currency: "ada" as "ada" | "token",
    tokenPolicy: "",
    tokenName: "tUSD",
    buyerPrice: "1",
    farmerPrice: "0.8",
    maxUnits: "100",
    advancePct: 50,
    deadline: inAWeek(),
    farmers: me,
    collector: me,
    arbiter: me,
    coopAddress: me,
    feeAddress: me,
  });
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  // A draft of the terms for the live summary; undefined while a field is invalid.
  const draft = useMemo((): Omit<OrderTerms, "seed"> | undefined => {
    if (!coop) return undefined;
    try {
      const currency: Currency =
        f.currency === "ada" ? ADA : { policy: f.tokenPolicy.trim().toLowerCase(), name: stringToHex(f.tokenName) };
      return {
        product: f.product,
        unit: f.unit,
        currency,
        buyer: props.me.keyHash,
        buyerAddress: me,
        coopAddress: f.coopAddress.trim(),
        collector: keyFrom(f.collector),
        arbiter: keyFrom(f.arbiter),
        feeAddress: f.feeAddress.trim(),
        settingsPolicy: coop.settingsPolicy,
        settingsTokenName: coop.settingsTokenName,
        buyerPricePerUnit: toBaseUnits(f.buyerPrice),
        farmerPricePerUnit: toBaseUnits(f.farmerPrice),
        maxUnits: BigInt(f.maxUnits),
        advancePct: f.advancePct,
        feeBps: 100,
        deadline: new Date(f.deadline).getTime(),
        farmers: lines(f.farmers).map((address) => ({ pkh: keyFrom(address), address })),
      };
    } catch {
      return undefined;
    }
  }, [f, coop, me, props.me.keyHash]);

  if (!coop) {
    return (
      <section className="panel">
        <h2>New order</h2>
        <p>Set up the co-op board first: every order is approved by it.</p>
        <a href="#/coop">Set up the co-op</a>
      </section>
    );
  }

  const open = async () => {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      if (draft.farmerPricePerUnit * 10_000n + draft.buyerPricePerUnit * 100n > draft.buyerPricePerUnit * 10_000n) {
        throw new Error("The farmer price plus the 1% fee must fit inside the buyer price.");
      }
      const settingsUtxo = await findSettings(coop.settingsPolicy, coop.settingsTokenName);
      if (!settingsUtxo) throw new Error("The co-op's settings were not found on chain yet. Try again shortly.");
      const seed = (await provider.fetchAddressUTxOs(me)).find(
        (u) => !u.output.scriptRef && u.output.amount.length === 1,
      );
      if (!seed) throw new Error("Your wallet needs a plain ADA UTxO to open an order from.");
      const terms: OrderTerms = { ...draft, seed: seed.input };
      const board = coop.board.slice(0, coop.threshold);
      const pending = await prepareOpen(props.me, terms, seed, settingsUtxo, board, setLog);
      props.onPending(pending, `${terms.product}: ${terms.maxUnits} ${terms.unit}`);
      setLog("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2>New order</h2>

      <fieldset className="advance">
        <legend>Advance at collection</legend>
        <div className="row">
          {PRESETS.map((p) => (
            <button
              key={p}
              className={f.advancePct === p ? "chip active" : "chip"}
              onClick={() => setF({ ...f, advancePct: p })}
            >
              {p === 0 ? "0% · pay after sale" : `${p}%`}
            </button>
          ))}
          <label className="inline">
            or
            <input
              type="number"
              min={0}
              max={100}
              value={f.advancePct}
              onChange={(e) => setF({ ...f, advancePct: Math.max(0, Math.min(100, Number(e.target.value))) })}
            />
            %
          </label>
        </div>
        <p className="tradeoff">{draft ? formatAdvanceTradeoff({ ...draft, seed: { txHash: "", outputIndex: 0 } }) : "…"}</p>
      </fieldset>

      <div className="grid">
        <label>
          Product
          <input value={f.product} onChange={set("product")} />
        </label>
        <label>
          Unit
          <input value={f.unit} onChange={set("unit")} />
        </label>
        <label>
          Currency
          <select value={f.currency} onChange={set("currency")}>
            <option value="ada">ADA</option>
            <option value="token">A token (stablecoin)</option>
          </select>
        </label>
        {f.currency === "token" && (
          <>
            <label>
              Token policy id
              <input value={f.tokenPolicy} onChange={set("tokenPolicy")} placeholder="56 hex characters" />
            </label>
            <label>
              Token name
              <input value={f.tokenName} onChange={set("tokenName")} />
            </label>
          </>
        )}
        <label>
          Buyer price per unit
          <input value={f.buyerPrice} onChange={set("buyerPrice")} />
        </label>
        <label>
          Farmer price per unit
          <input value={f.farmerPrice} onChange={set("farmerPrice")} />
        </label>
        <label>
          Most units
          <input value={f.maxUnits} onChange={set("maxUnits")} />
        </label>
        <label>
          Deadline
          <input type="datetime-local" value={f.deadline} onChange={set("deadline")} />
        </label>
      </div>

      <details>
        <summary>Who is involved (all default to your wallet, for a trial on your own)</summary>
        <label>
          Farmers' addresses, one per line
          <textarea rows={3} value={f.farmers} onChange={set("farmers")} />
        </label>
        <div className="grid">
          <label>
            Collector
            <input value={f.collector} onChange={set("collector")} />
          </label>
          <label>
            Arbiter
            <input value={f.arbiter} onChange={set("arbiter")} />
          </label>
          <label>
            Co-op address (receives its share, pays collection fees)
            <input value={f.coopAddress} onChange={set("coopAddress")} />
          </label>
          <label>
            Platform fee address
            <input value={f.feeAddress} onChange={set("feeAddress")} />
          </label>
        </div>
      </details>

      {draft ? (
        <p className="summary">{orderSummary({ ...draft, seed: { txHash: "", outputIndex: 0 } })}</p>
      ) : (
        <p className="error">Check the fields: one of them is not valid yet.</p>
      )}
      <p className="small">
        You are the buyer. Opening publishes the order's scripts (two transactions you sign), then prepares the
        Open transaction for you and {coop.threshold} board member{coop.threshold > 1 ? "s" : ""} to sign.
      </p>
      <button className="primary" disabled={busy || !draft} onClick={open}>
        Open order
      </button>
      {log && <p className="status">{log}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
