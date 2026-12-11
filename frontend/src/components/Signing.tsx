// The signing hand-off. A transaction that needs several people's signatures
// is passed between them: each connects their wallet and signs, or copies the
// transaction to the next person, who pastes it here. Once every required key
// has signed, anyone can submit it.
import { useEffect, useState } from "react";

import { type Connected, explorerTx, signWith, signersOf, submitAndWait } from "../lib/chain";
import type { Pending } from "../lib/flows";
import { short } from "../lib/input";

export function Signing(props: {
  pending: Pending;
  me: Connected | null;
  onDone: (txHash: string) => void;
  onCancel: () => void;
}) {
  const [tx, setTx] = useState(props.pending.tx);
  const [signed, setSigned] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    signersOf(tx).then(setSigned, () => setSigned([]));
  }, [tx]);

  const missing = props.pending.required.filter((r) => !signed.includes(r.keyHash));
  const iCanSign = props.me && missing.some((r) => r.keyHash === props.me!.keyHash);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel signing">
      <h2>{props.pending.title}</h2>
      <p>This transaction needs these signatures before it can be submitted:</p>
      <ul className="signers">
        {props.pending.required.map((r) => (
          <li key={r.keyHash} className={signed.includes(r.keyHash) ? "done" : ""}>
            <span>{signed.includes(r.keyHash) ? "✓" : "○"}</span> {r.label}{" "}
            <code title={r.keyHash}>{short(r.keyHash)}</code>
            {props.me?.keyHash === r.keyHash && <em> (your wallet)</em>}
          </li>
        ))}
      </ul>

      <div className="row">
        <button disabled={busy || !iCanSign} onClick={() => run(async () => setTx(await signWith(props.me!, tx)))}>
          Sign with connected wallet
        </button>
        <button
          disabled={busy || missing.length > 0}
          className="primary"
          onClick={() => run(async () => props.onDone(await submitAndWait(tx, setStatus)))}
        >
          Submit
        </button>
        <button className="quiet" disabled={busy} onClick={props.onCancel}>
          Cancel
        </button>
      </div>

      {missing.length > 0 && (
        <details>
          <summary>Pass it to the next signer</summary>
          <p>
            Copy this transaction and send it to the next signer. They open this app, connect their wallet,
            and paste it under “Continue a transaction”.
          </p>
          <textarea readOnly value={tx} rows={4} onFocus={(e) => e.currentTarget.select()} />
          <button onClick={() => navigator.clipboard.writeText(JSON.stringify({ ...props.pending, tx }))}>
            Copy for the next signer
          </button>
        </details>
      )}
      {status && <p className="status">{status}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** Paste a transaction someone else started, to sign or submit it here. */
export function ContinuePasted(props: { onLoad: (p: Pending) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  return (
    <section className="panel">
      <h2>Continue a transaction</h2>
      <p>Paste what another signer copied to you.</p>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <button
        onClick={() => {
          try {
            const p = JSON.parse(text) as Pending;
            if (!p.tx || !Array.isArray(p.required)) throw new Error();
            props.onLoad(p);
            setText("");
          } catch {
            setError("That is not a transaction copied from this app.");
          }
        }}
      >
        Load
      </button>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

export const TxLink = ({ hash }: { hash: string }) => (
  <a href={explorerTx(hash)} target="_blank" rel="noreferrer">
    <code>{short(hash)}</code>
  </a>
);
