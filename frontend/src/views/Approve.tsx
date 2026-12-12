// An approval someone shared: what signing it agrees to, who has signed,
// and the next step for the person reading it.
import { useEffect, useMemo, useState } from "react";

import { Problem, TxLink, Working } from "../components/Bits";
import { CopyLink } from "../components/CopyLink";
import { type Connected, signWith } from "../lib/chain";
import type { Pending } from "../lib/flows";
import { type Kept, approveRoute, checkApproval, submitApproval } from "../lib/handoff";
import { decode, linkTo } from "../lib/links";
import { type ApprovalState, approvalState, missingSigners, plainError, timeLeft } from "../lib/status";
import { joinNames } from "../lib/present";
import { keepInInbox, loadInbox } from "../lib/store";

/** The link's approval, or this browser's copy of it if that has more signatures. */
function pick(code: string): Kept | null {
  let fromLink: Pending;
  try {
    fromLink = decode<Pending>(code);
    if (!fromLink.tx || !Array.isArray(fromLink.required)) return null;
  } catch {
    return null;
  }
  const kept = loadInbox()[`${fromLink.createdAt}-${fromLink.title}`];
  return kept && (kept.submitted || kept.tx.length > fromLink.tx.length) ? kept : fromLink;
}

/** Which page an order opens on for the person who signed. */
function orderRoute(p: Pending, me: Connected, hash: string) {
  if (p.opens) return hash ? `#/buyer/order/${hash}` : "#/buyer";
  if (!p.orderTx) return undefined;
  const mine = p.required.find((r) => r.keyHash === me.keyHash)?.label ?? "";
  const role = /buyer/i.test(mine)
    ? "buyer"
    : mine === "" || /board|collector|arbiter/i.test(mine)
      ? "coop"
      : "farmer";
  return `#/${role}/order/${p.orderTx}`;
}

export function Approve({ me, code }: { me: Connected; code: string }) {
  const first = useMemo(() => pick(code), [code]);
  const [p, setP] = useState<Kept | null>(first);
  const [signed, setSigned] = useState<string[]>([]);
  const [state, setState] = useState<ApprovalState | null>(null);
  const [checked, setChecked] = useState(true);
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => setP(first), [first]);

  // Keep it in this browser's list, so it is here next visit.
  useEffect(() => {
    if (p) keepInInbox(p);
  }, [p]);

  useEffect(() => {
    if (!p) return;
    let stop = false;
    checkApproval(p, me.keyHash).then((r) => {
      if (stop) return;
      setSigned(r.signed);
      setState(r.state);
      setChecked(r.checked);
    });
    return () => {
      stop = true;
    };
  }, [p, me.keyHash]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // After an Open is submitted, go to the new order.
  useEffect(() => {
    if (p?.opens && state?.kind === "submitted") window.location.hash = `#/buyer/order/${state.hash}`;
  }, [p, state]);

  if (!p) {
    return (
      <section className="approve">
        <h1>This approval link is incomplete</h1>
        <p className="lede">
          Part of the link is missing, often because it was cut short when it was copied. Ask the person who sent it
          for the link again.
        </p>
      </section>
    );
  }

  const s = state ?? approvalState(p, signed, me.keyHash, now);
  const missing = missingSigners(p.required, signed);
  const meNeeded = missing.some((m) => m.keyHash === me.keyHash);
  const others = missing.filter((m) => m.keyHash !== me.keyHash).map((m) => m.label);
  const share = linkTo(approveRoute(p));

  const sign = async () => {
    setBusy(true);
    setError("");
    try {
      setLog("Waiting for your wallet");
      const tx = await signWith(me, p.tx);
      const next = { ...p, tx };
      keepInInbox(next);
      window.history.replaceState(null, "", `#/${approveRoute(next)}`);
      setP(next);
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
      setLog("");
    }
  };

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const hash = await submitApproval(p, p.tx, setLog);
      setP({ ...p, submitted: hash });
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
      setLog("");
    }
  };

  const back = orderRoute(p, me, s.kind === "submitted" ? s.hash : "");

  return (
    <section className="approve">
      <p className="back">
        <a href={back ?? "#/"}>{back ? "Back to the order" : "Farmgate"}</a>
      </p>
      <h1>{p.title}</h1>
      <p className={`ap-banner ap-${s.kind}`} role="status">
        {s.kind === "submitted" && "Done. This is on Cardano."}
        {s.kind === "stale" &&
          "Out of date. The order changed after this was prepared, for example another delivery was recorded, so Cardano would refuse it."}
        {s.kind === "expired" && "Expired. It was not fully signed in time, so Cardano would refuse it."}
        {s.kind === "ready" && "Everyone has signed. Submit it to Cardano to finish."}
        {s.kind === "needs-you" &&
          `Your signature is needed${others.length ? `, then ${joinNames(others)}` : ""}. This ${timeLeft(p.expiresAt, now)}.`}
        {s.kind === "waiting" &&
          `Waiting for ${joinNames(s.on)} to sign. This ${timeLeft(p.expiresAt, now)}.`}
      </p>
      {!checked && s.kind !== "submitted" && (
        <p className="fine">Cardano could not be reached just now, so whether this is still current was not checked.</p>
      )}

      <h2 className="small-h">What signing this agrees to</h2>
      <ul className="points">
        {p.summary.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <h2 className="small-h">Signatures</h2>
      <ul className="signers">
        {p.required.map((r) => {
          const done = signed.includes(r.keyHash);
          return (
            <li key={r.keyHash} className={done ? "signed" : ""}>
              <span className="tick" aria-hidden="true">
                {done ? "✓" : ""}
              </span>
              <span>
                <strong>{r.label}</strong> <span className="fine">{done ? "has signed" : "has not signed yet"}</span>
              </span>
              {r.keyHash === me.keyHash && <span className="you">You</span>}
            </li>
          );
        })}
      </ul>

      {s.kind === "submitted" && (
        <div className="actions-row">
          {back && (
            <a className="button go" href={back}>
              Back to the order
            </a>
          )}
          <TxLink hash={s.hash}>See it on the explorer</TxLink>
        </div>
      )}

      {(s.kind === "needs-you" || s.kind === "ready" || s.kind === "waiting") && (
        <>
          <div className="actions-row">
            {meNeeded && (
              <button className="go" disabled={busy} onClick={sign}>
                {p.title.startsWith("Farm-gate receipt") ? "Sign receipt" : "Sign with my wallet"}
              </button>
            )}
            {s.kind === "ready" && (
              <button className="go" disabled={busy} onClick={submit}>
                Submit to Cardano
              </button>
            )}
          </div>
          <Working text={log} />
          <Problem text={error} />
          {missing.length > 0 && !(missing.length === 1 && meNeeded) && (
            <div className="handover">
              <h2 className="small-h">
                {meNeeded ? "After you sign, send this to " : "Send this to "}
                {joinNames(others.length ? others : missing.map((m) => m.label))}
              </h2>
              <p className="quiet">
                Each one opens the link, connects their wallet and signs. The link carries every signature so far, so
                send the newest one. The last to sign submits it.
              </p>
              <CopyLink url={share} label="Approval link" />
            </div>
          )}
        </>
      )}

      {(s.kind === "stale" || s.kind === "expired") && (
        <div className="actions-row">
          {back && (
            <a className="button go" href={back}>
              Prepare it again from the order
            </a>
          )}
          <span className="fine">Nothing was paid. Whoever prepared it can make a fresh one from the order page.</span>
        </div>
      )}
    </section>
  );
}
