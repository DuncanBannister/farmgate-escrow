// Small shared pieces: the order's progress track, the farm-gate receipt,
// links to the explorer, and status lines.
import type { ReactNode } from "react";
import type { Currency } from "farmgate-escrow-off-chain";

import { explorerTx } from "../lib/chain";
import { short } from "../lib/input";
import { STAGES, type Stage } from "../lib/orders";
import { formatAmount } from "../lib/present";

export function Track({ stage }: { stage: Stage | "agreed" }) {
  const at = STAGES.findIndex((s) => s.key === stage);
  return (
    <ol className="track" aria-label="Order progress">
      {STAGES.map((s, i) => (
        <li key={s.key} className={i < at || stage === "closed" ? "done" : i === at ? "now" : ""}>
          {s.label}
        </li>
      ))}
    </ol>
  );
}

export function Receipt(props: {
  farmer: string;
  units: bigint;
  unit: string;
  product: string;
  advanced: bigint;
  currency: Currency;
}) {
  const none = props.units === 0n;
  return (
    <article className={none ? "receipt empty-r" : "receipt"}>
      <span className="stamp">{none ? "Nothing yet" : "Signed"}</span>
      <div className="who-r">{props.farmer}</div>
      <p className="qty">{props.units.toString()}</p>
      <div className="unit">
        × {props.unit} of {props.product}
      </div>
      <div className="paid">
        <span>Paid at the gate</span>
        <strong>{formatAmount(props.advanced, props.currency)}</strong>
      </div>
    </article>
  );
}

export const TxLink = ({ hash, children }: { hash: string; children?: ReactNode }) => (
  <a href={explorerTx(hash)} target="_blank" rel="noreferrer">
    {children ?? <span className="hash">{short(hash)}</span>}
  </a>
);

export const Working = ({ text }: { text: string }) => (text ? <p className="working">{text}</p> : null);
export const Problem = ({ text }: { text: string }) => (text ? <p className="error" role="alert">{text}</p> : null);

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const Logo = () => (
  <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="7" fill="#1D5C45" />
    <path d="M8 23h16M11 23V13l5-4 5 4v10" stroke="#F0B429" strokeWidth="2.4" fill="none" strokeLinejoin="round" />
  </svg>
);
