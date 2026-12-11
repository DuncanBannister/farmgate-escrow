// A person's orders as rows: what it is, where it stands, what is held, and
// the next step for them.
import type { ReactNode } from "react";

import type { MyOrder, Role, Stage } from "../lib/orders";
import { formatAmount } from "../lib/present";
import { plainError } from "../lib/status";
import { Working } from "./Bits";

const STAGE_TEXT: Record<Stage, string> = {
  deposit: "Waiting for the buyer's deposit",
  collecting: "Collecting at the farm gate",
  closed: "Settled or closed",
};

export function OrderRows(props: {
  orders: MyOrder[] | null;
  error: string;
  role: Role;
  empty: ReactNode;
  next?: (o: MyOrder) => string | undefined;
  onRetry?: () => void;
}) {
  if (props.error) {
    return (
      <div className="error" role="alert">
        <p>Your orders could not be read from Cardano. {plainError(props.error)}</p>
        {props.onRetry && (
          <button className="link" onClick={props.onRetry}>
            Try again
          </button>
        )}
      </div>
    );
  }
  if (!props.orders) return <Working text="Finding your orders on Cardano" />;
  if (props.orders.length === 0) return <div className="empty">{props.empty}</div>;
  const open = props.orders.filter((o) => o.stage !== "closed");
  const closed = props.orders.filter((o) => o.stage === "closed");
  return (
    <>
      <ul className="rows">
        {[...open, ...closed].map((o) => {
          const t = o.terms;
          const next = props.next?.(o);
          return (
            <li key={o.openTx} className={o.stage === "closed" ? "closed-row" : ""}>
              <div>
                <a className="title" href={`#/${props.role}/order/${o.openTx}`}>
                  {cap(t.product)}, up to {t.maxUnits.toString()} × {t.unit}
                </a>
                <p className="row-meta">
                  <span className={`stage stage-${o.stage}`}>{STAGE_TEXT[o.stage]}</span>
                  {o.stage !== "closed" && (
                    <span className="quiet">
                      {o.collected.toString()} of {t.maxUnits.toString()} collected
                    </span>
                  )}
                </p>
                {next && <p className="next">{next}</p>}
              </div>
              <div className="row-fig">
                {o.stage !== "closed" && (
                  <>
                    <span className="fine">Held in escrow</span>
                    <strong className="num">{formatAmount(o.held, t.currency)}</strong>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
