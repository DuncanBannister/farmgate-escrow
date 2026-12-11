// Farmgate Escrow: one page with three views (co-op, new order, an order),
// chosen by the address bar's #/ route. No accounts: a person is their
// connected Cardano wallet.
import { useEffect, useState } from "react";

import { ContinuePasted, Signing, TxLink } from "./components/Signing";
import { CHAIN_READY, type Connected, NETWORK, connect, installedWallets } from "./lib/chain";
import type { Pending } from "./lib/flows";
import { short } from "./lib/input";
import { loadOrders, rememberOrder } from "./lib/store";
import { Coop } from "./screens/Coop";
import { NewOrder } from "./screens/NewOrder";
import { OrderView } from "./screens/OrderView";

const useRoute = () => {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash.replace(/^#\/?/, "").split("/");
};

export function App() {
  const [me, setMe] = useState<Connected | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<{ p: Pending; openTitle?: string } | null>(null);
  const [lastTx, setLastTx] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [view, arg] = useRoute();

  if (!CHAIN_READY) return <Setup />;

  const wallets = installedWallets();
  const onDone = (hash: string) => {
    if (pending?.openTitle) {
      rememberOrder({ openTx: hash, title: pending.openTitle });
      window.location.hash = `#/order/${hash}`;
    }
    setLastTx(hash);
    setPending(null);
    setRefreshKey((k) => k + 1);
  };

  return (
    <div className="app">
      <header>
        <a href="#/" className="brand">
          Farmgate Escrow
        </a>
        <nav>
          <a href="#/coop">Co-op</a>
          <a href="#/new">New order</a>
          <a href="#/">Orders</a>
        </nav>
        <div className="wallet">
          {me ? (
            <span title={me.address}>
              {me.name} · <code>{short(me.address)}</code>
            </span>
          ) : wallets.length === 0 ? (
            <span className="small">Install a Cardano wallet (such as Lace) set to {NETWORK}</span>
          ) : (
            wallets.map((w) => (
              <button
                key={w.id}
                onClick={() =>
                  connect(w.id).then(
                    (c) => {
                      setMe(c);
                      setError("");
                    },
                    (e) => setError(e instanceof Error ? e.message : String(e)),
                  )
                }
              >
                Connect {w.name}
              </button>
            ))
          )}
        </div>
      </header>
      <main>
        {error && <p className="error">{error}</p>}
        {lastTx && (
          <p className="callout">
            Submitted: <TxLink hash={lastTx} />
          </p>
        )}
        {pending && (
          <Signing pending={pending.p} me={me} onDone={onDone} onCancel={() => setPending(null)} />
        )}
        {!me && view !== "order" ? (
          <Welcome />
        ) : view === "coop" ? (
          <Coop me={me!} />
        ) : view === "new" ? (
          <NewOrder me={me!} onPending={(p, title) => setPending({ p, openTitle: title })} />
        ) : view === "order" && arg ? (
          <OrderView openTx={arg} me={me} refreshKey={refreshKey} onPending={(p) => setPending({ p })} />
        ) : (
          <Orders onLoad={(p) => setPending({ p })} />
        )}
      </main>
      <footer className="small">
        On {NETWORK}. Built on IOG's ContractsLibrary smart wallet and settings, with MeshJS.
      </footer>
    </div>
  );
}

function Welcome() {
  return (
    <section className="panel">
      <h1>Pre-financed orders for farmer co-ops</h1>
      <p>
        A buyer pays for an order up front into escrow. Farmers can be paid an advance the moment they deliver,
        and everyone is paid automatically when the order settles. No one, not even the co-op's officials, can
        move the money anywhere else.
      </p>
      <p>Connect a Cardano wallet set to {NETWORK}, with some test ADA, to begin.</p>
    </section>
  );
}

function Orders(props: { onLoad: (p: Pending) => void }) {
  const [hash, setHash] = useState("");
  const orders = loadOrders();
  return (
    <>
      <section className="panel">
        <h2>Orders</h2>
        {orders.length === 0 ? (
          <p>No orders opened from this browser yet. Start with the co-op board, then a new order.</p>
        ) : (
          <ul>
            {orders.map((o) => (
              <li key={o.openTx}>
                <a href={`#/order/${o.openTx}`}>{o.title}</a> <code className="small">{short(o.openTx)}</code>
              </li>
            ))}
          </ul>
        )}
        <label>
          Look up an order by the transaction that opened it
          <div className="row">
            <input value={hash} onChange={(e) => setHash(e.target.value.trim())} placeholder="64 hex characters" />
            <button disabled={!/^[0-9a-f]{64}$/.test(hash)} onClick={() => (window.location.hash = `#/order/${hash}`)}>
              Open
            </button>
          </div>
        </label>
      </section>
      <ContinuePasted onLoad={props.onLoad} />
    </>
  );
}

function Setup() {
  return (
    <div className="app">
      <main>
        <section className="panel">
          <h1>One step before the app can start</h1>
          <p>
            The app reaches Cardano through a Demeter API key, which it reads from a file only your computer sees.
          </p>
          <ol>
            <li>
              Copy <code>frontend/.env.example</code> to <code>frontend/.env.local</code>.
            </li>
            <li>
              Paste your Demeter API key for <strong>{NETWORK}</strong> after <code>DEMETER_API_KEY=</code>.
            </li>
            <li>
              Stop and run <code>just frontend</code> again.
            </li>
          </ol>
        </section>
      </main>
    </div>
  );
}
