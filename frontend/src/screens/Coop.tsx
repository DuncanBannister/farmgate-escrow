// Launch the co-op's board: the members whose signatures approve payouts, and
// how many of them must sign. One wallet can be the whole board for a trial.
import { useState } from "react";

import { TxLink } from "../components/Signing";
import type { Connected } from "../lib/chain";
import { launchCoop } from "../lib/flows";
import { keyFrom, lines, short } from "../lib/input";
import { type SavedCoop, loadCoop, saveCoop } from "../lib/store";

export function Coop(props: { me: Connected }) {
  const [saved, setSaved] = useState<SavedCoop | null>(loadCoop());
  const [board, setBoard] = useState(props.me.address);
  const [threshold, setThreshold] = useState(1);
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const [txHash, setTxHash] = useState("");
  const [busy, setBusy] = useState(false);

  const launch = async () => {
    setBusy(true);
    setError("");
    try {
      const members = lines(board).map(keyFrom);
      if (threshold < 1 || threshold > members.length) {
        throw new Error(`The threshold must be between 1 and ${members.length}.`);
      }
      const r = await launchCoop(props.me, { board: members, threshold }, setLog);
      const coop: SavedCoop = {
        settingsPolicy: r.settingsPolicy,
        settingsTokenName: r.settingsTokenName,
        board: members.map((keyHash, i) => ({ label: `Board ${i + 1}`, keyHash })),
        threshold,
      };
      saveCoop(coop);
      setSaved(coop);
      setTxHash(r.txHash);
      setLog("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2>Co-op board</h2>
      {saved && (
        <div className="callout">
          <p>
            Your co-op is set up: {saved.threshold} of {saved.board.length} board members must approve payouts.
          </p>
          <p className="small">
            Settings policy <code>{short(saved.settingsPolicy)}</code>
            {txHash && (
              <>
                {" "}
                · launched in <TxLink hash={txHash} />
              </>
            )}
          </p>
        </div>
      )}
      <p>
        The board approves every payout from an order. Enter each member's address or key hash, one per line.
        To try the app on your own, leave just your address with a threshold of 1.
      </p>
      <label>
        Board members
        <textarea rows={3} value={board} onChange={(e) => setBoard(e.target.value)} />
      </label>
      <label>
        Signatures required
        <input type="number" min={1} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
      </label>
      <button className="primary" disabled={busy} onClick={launch}>
        {saved ? "Launch a new co-op" : "Launch co-op"}
      </button>
      {log && <p className="status">{log}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
