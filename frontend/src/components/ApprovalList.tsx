// Approvals this browser is part of, with where each one stands: needs your
// signature, waiting for someone, ready to submit, expired or out of date.
import { useEffect, useState } from "react";

import type { Connected } from "../lib/chain";
import type { Role } from "../lib/orders";
import { type Kept, approveRoute, checkApproval, inboxList } from "../lib/handoff";
import { type ApprovalState, approvalState, stateLine, timeLeft } from "../lib/status";
import { dropFromInbox } from "../lib/store";
import { TxLink } from "./Bits";

const tone = (s: ApprovalState) =>
  s.kind === "needs-you" || s.kind === "ready"
    ? "act"
    : s.kind === "stale" || s.kind === "expired"
      ? "off"
      : s.kind === "submitted"
        ? "done"
        : "wait";

export function ApprovalList(props: {
  me: Connected;
  orderTx?: string;
  /** Only the approvals that belong on this role's page. */
  role?: Role;
  heading?: string;
  /** Shown when there is nothing to list; omit to hide the section. */
  empty?: string;
}) {
  const [items, setItems] = useState<Kept[]>(() => inboxList(props.orderTx, props.role, props.me.keyHash));
  const [states, setStates] = useState<Record<string, ApprovalState>>({});
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const list = inboxList(props.orderTx, props.role, props.me.keyHash);
    setItems(list);
    let stop = false;
    for (const p of list) {
      checkApproval(p, props.me.keyHash).then(({ state }) => {
        if (!stop) setStates((s) => ({ ...s, [key(p)]: state }));
      });
    }
    return () => {
      stop = true;
    };
  }, [props.me.keyHash, props.orderTx, props.role, tick]);

  // Older finished ones drop out of the list after a day.
  const shown = items.filter((p) => !p.submitted || Date.now() - p.createdAt < 86_400_000);
  if (shown.length === 0) {
    if (!props.empty) return null;
    return (
      <section className="section">
        <h2>{props.heading ?? "Approvals in progress"}</h2>
        <p className="empty">{props.empty}</p>
      </section>
    );
  }

  const order = { "needs-you": 0, ready: 1, waiting: 2, stale: 3, expired: 4, submitted: 5 } as const;
  const stateOf = (p: Kept) =>
    states[key(p)] ?? approvalState(p, [], props.me.keyHash, Date.now());
  const sorted = [...shown].sort((a, b) => order[stateOf(a).kind] - order[stateOf(b).kind]);

  return (
    <section className="section">
      <h2>{props.heading ?? "Approvals in progress"}</h2>
      <ul className="rows approvals">
        {sorted.map((p) => {
          const s = stateOf(p);
          const live = s.kind !== "submitted" && s.kind !== "stale" && s.kind !== "expired";
          return (
            <li key={key(p)} className={`ap-${tone(s)}`}>
              <div>
                <a className="title" href={`#/${approveRoute(p)}`}>
                  {p.title}
                </a>
                {p.summary[0] && <p className="quiet ap-sum">{p.summary[0]}</p>}
                <p className="ap-state">
                  <span className="dot" aria-hidden="true" />
                  {stateLine(s)}
                  {live && <span className="fine">, {timeLeft(p.expiresAt, Date.now())}</span>}
                </p>
              </div>
              <div className="ap-do">
                {s.kind === "submitted" ? (
                  <TxLink hash={s.hash}>See it on the explorer</TxLink>
                ) : live ? (
                  <a className={s.kind === "waiting" ? "button" : "button go"} href={`#/${approveRoute(p)}`}>
                    {s.kind === "needs-you" ? "Review and sign" : s.kind === "ready" ? "Submit it" : "Share the link"}
                  </a>
                ) : (
                  <button
                    className="link"
                    onClick={() => {
                      dropFromInbox(p);
                      setTick((t) => t + 1);
                    }}
                  >
                    Remove from my list
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const key = (p: Kept) => `${p.createdAt}-${p.title}`;
