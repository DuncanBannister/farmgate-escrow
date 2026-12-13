// Farmgate: one app, three ways in. A person is their connected Cardano
// wallet; the chain holds every order, so they can leave and come back from
// any browser. Routes live in the address bar's #/.
//
//   #/                      landing page
//   #/coop                  co-op home      #/coop/draft     draft an order
//   #/buyer                 buyer home      #/buyer/review/<code>  review a proposal
//   #/farmer                farmer home
//   #/<role>/order/<openTx> an order, seen as that role
//   #/approve/<code>        an approval someone shared
import { useEffect, useState } from "react";

import { Logo, Problem } from "./components/Bits";
import { CHAIN_READY, type Connected, NETWORK, connect, installedWallets } from "./lib/chain";
import { short } from "./lib/input";
import type { Role } from "./lib/orders";
import { lastWallet, rememberWallet } from "./lib/store";
import { Landing } from "./views/Landing";
import { Approve } from "./views/Approve";
import { BuyerHome, ReviewProposal } from "./views/Buyer";
import { CoopHome, DraftOrder } from "./views/Coop";
import { FarmerHome } from "./views/Farmer";
import { OrderPage } from "./views/OrderPage";

function useRoute(): string[] {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash.replace(/^#\/?/, "").split("/").filter(Boolean);
}

const ROLES: Array<{ key: Role; label: string }> = [
  { key: "coop", label: "Co-op" },
  { key: "buyer", label: "Buyer" },
  { key: "farmer", label: "Farmer" },
];

export function App() {
  const route = useRoute();
  const [me, setMe] = useState<Connected | null>(null);
  const [error, setError] = useState("");

  // Reconnect the wallet used last time, so returning picks up where it left off.
  useEffect(() => {
    const name = lastWallet();
    if (name && CHAIN_READY && installedWallets().some((w) => w.id === name)) {
      connect(name).then(setMe, () => rememberWallet(null));
    }
  }, []);

  // Lace decides which account a site sees. "Change account" asks again,
  // picking up the account that's active in Lace now; coming back to the page
  // does the same, so switching accounts in Lace is enough.
  const [notice, setNotice] = useState("");
  const changeAccount = async (quiet = false) => {
    if (!me) return;
    try {
      const c = await connect(me.name);
      if (c.address === me.address) {
        if (!quiet) {
          setNotice(
            "Lace is still on the same account. Choose another account in Lace, then click Change account again. If it doesn't change, reload the page.",
          );
        }
        return;
      }
      setMe(c);
      setError("");
      setNotice(`Now using ${short(c.address)}.`);
    } catch (e) {
      if (!quiet) setError(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    if (!me) return;
    const check = () => {
      if (document.visibilityState === "visible") void changeAccount(true);
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  });

  if (!CHAIN_READY) return <Setup />;

  const [first, second, third] = route;
  const role = ROLES.find((r) => r.key === first)?.key;

  const doConnect = (id: string) =>
    connect(id).then(
      (c) => {
        setMe(c);
        rememberWallet(id);
        setError("");
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );

  let body;
  if (!first) body = <Landing />;
  else if (!me) body = <ConnectFirst onConnect={doConnect} />;
  else if (first === "approve" && second) body = <Approve me={me} code={second} />;
  else if (role && second === "order" && third) body = <OrderPage me={me} role={role} openTx={third} />;
  else if (first === "coop" && second === "draft") body = <DraftOrder me={me} />;
  else if (first === "coop") body = <CoopHome me={me} />;
  else if (first === "buyer" && second === "review" && third) body = <ReviewProposal me={me} code={third} />;
  else if (first === "buyer") body = <BuyerHome me={me} />;
  else if (first === "farmer") body = <FarmerHome me={me} />;
  else body = <Landing />;

  return (
    <>
      <header className="top">
        <div className="top-in">
          <a href="#/" className="brand">
            <Logo /> Farmgate
          </a>
          <nav className="roles" aria-label="Your role">
            <span className="lead">I'm the</span>
            {ROLES.map((r) => (
              <a key={r.key} href={`#/${r.key}`} aria-current={role === r.key ? "page" : undefined}>
                {r.label}
              </a>
            ))}
          </nav>
          <div className="who">
            {me ? (
              <>
                <span title={me.address}>
                  {me.name}, <span className="hash">{short(me.address)}</span>
                </span>
                <button className="link" style={{ color: "#dfe8e3" }} onClick={() => void changeAccount()}>
                  Change account
                </button>
                <button
                  className="link"
                  style={{ color: "#dfe8e3" }}
                  onClick={() => {
                    setMe(null);
                    setNotice("");
                    rememberWallet(null);
                  }}
                >
                  Disconnect
                </button>
              </>
            ) : (
              <WalletButtons onConnect={doConnect} />
            )}
          </div>
        </div>
      </header>
      <main className="page">
        <Problem text={error} />
        {notice && (
          <p className="note" role="status">
            {notice}{" "}
            <button className="link" onClick={() => setNotice("")}>
              Dismiss
            </button>
          </p>
        )}
        <div key={me?.address ?? "none"}>{body}</div>
        <footer className="foot fine">
          Running on Cardano {NETWORK}. Escrow built on IOG's ContractsLibrary smart wallet and settings.
        </footer>
      </main>
    </>
  );
}

function WalletButtons(props: { onConnect: (id: string) => void }) {
  const wallets = installedWallets();
  if (wallets.length === 0) {
    return (
      <a href="https://www.lace.io" target="_blank" rel="noreferrer" style={{ color: "#f0b429" }}>
        Get a Cardano wallet
      </a>
    );
  }
  return (
    <>
      {wallets.map((w) => (
        <button key={w.id} onClick={() => props.onConnect(w.id)}>
          Connect {w.name}
        </button>
      ))}
    </>
  );
}

function ConnectFirst(props: { onConnect: (id: string) => void }) {
  return (
    <section className="approve">
      <h1>Connect your wallet</h1>
      <p className="lede">
        Your wallet is how Farmgate knows you. Your orders, receipts and approvals are found from it, on any
        device.
      </p>
      <p className="quiet">Use a Cardano wallet such as Lace or Eternl, set to {NETWORK}, with some test ADA.</p>
      <div className="actions-row">
        <WalletButtons onConnect={props.onConnect} />
      </div>
    </section>
  );
}

function Setup() {
  return (
    <main className="page">
      <section className="approve">
        <h1>One step before Farmgate can start</h1>
        <p className="lede">The app reaches Cardano through a Demeter API key, kept in a file only your computer reads.</p>
        <ol className="points">
          <li>
            Copy <code>.env.example</code> to <code>.env</code> at the project root.
          </li>
          <li>
            Paste your Demeter API key for {NETWORK} after <code>DEMETER_API_KEY=</code>.
          </li>
          <li>
            Stop and run <code>just frontend</code> again.
          </li>
        </ol>
      </section>
    </main>
  );
}
