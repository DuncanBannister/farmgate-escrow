// The escrow panel beside an order: the headline amount, then rows of
// figures. Rows marked `risk` are money paid at the gate or at risk.
import type { ReactNode } from "react";

export function Escrow(props: {
  label: string;
  big: string;
  sub?: ReactNode;
  rows: Array<{ label: string; value: string; risk?: boolean }>;
  children?: ReactNode;
}) {
  return (
    <aside className="escrow" aria-label="Escrow">
      <header>
        <span className="fine">{props.label}</span>
        <p className="big num">{props.big}</p>
        {props.sub && <span className="fine">{props.sub}</span>}
      </header>
      <dl>
        {props.rows.map((r) => (
          <div key={r.label} className={r.risk ? "risk" : undefined}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      {props.children && <div className="escrow-more">{props.children}</div>}
    </aside>
  );
}
