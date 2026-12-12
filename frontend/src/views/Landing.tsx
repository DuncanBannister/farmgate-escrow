// The public front page: what Farmgate is, the problem it answers, how an
// order works, what we stand for, and the three ways in.
import { useState } from "react";

import "./landing.css";

const SOURCES = {
  peri: "https://peri.umass.edu/images/publication/WP357.pdf",
  decibels: "https://60decibels.com/?p=5381",
  tirlan: "https://www.tirlanfarmlife.com/news/prepare-now-for-twice-monthly-milk-payments",
  ethiopia: "https://link.springer.com/doi/10.1186/s40100-023-00256-9",
  msu: "https://www.canr.msu.edu/fsp/countries/aglc-rwanda-and-burundi/Backgrounder_5.pdf",
  usda: "https://rd.usda.gov/sites/default/files/rr168.pdf",
  sharedInterest: "https://shared-interest.com/borrow/types-finance",
};

const Source = ({ href, children }: { href: string; children: string }) => (
  <a className="lp-source" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

// Illustrative only: one farmer's delivery worth $1,000 at the farmer price.
const DELIVERY = 1000;
const SETTINGS = [
  { pct: 0, name: "Paid after sale", note: "Nothing moves at the gate. The signed receipt is the farmer's proof of delivery and their claim at settlement." },
  { pct: 30, name: "Pooling, light", note: "Cash in hand on the day, with most of the value paid once the buyer accepts the order." },
  { pct: 50, name: "Pooling, half up front", note: "Half on delivery, half at settlement. This matches the least a fair trade buyer must pre-pay when a producer group asks." },
];

const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

export function Landing() {
  const [pct, setPct] = useState(50);
  const chosen = SETTINGS.find((s) => s.pct === pct)!;
  const atGate = (DELIVERY * pct) / 100;
  const later = DELIVERY - atGate;

  const scrollTo = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="landing">
      <section className="lp-hero" aria-labelledby="lp-title">
        <div className="lp-hero-copy">
          <h1 id="lp-title">
            <span>The buyer pays up front.</span> <span>The farmer is paid at the gate.</span>
          </h1>
          <p className="lp-lede">
            Farmgate is an escrow for farmer co-operatives and the buyers who trade with them. The buyer locks
            the price of an order before harvest. Farmers can be paid part of it the moment they deliver, and
            everyone else is paid the day the buyer accepts the goods.
          </p>
          <p className="lp-crops">For coffee, cocoa, grain, milk, honey or anything else a co-op collects.</p>
          <div className="lp-actions">
            <a className="button go" href="#/coop">
              Open an order as a co-op
            </a>
            <button type="button" onClick={() => scrollTo("lp-how")}>
              See how an order works
            </button>
          </div>
        </div>

        <figure className="lp-ticket-wrap">
          <article className="lp-ticket" aria-label="Example farm-gate receipt">
            <span className="lp-stamp" aria-hidden="true">
              Signed
            </span>
            <p className="lp-ticket-head">Farm-gate receipt</p>
            <p className="lp-ticket-who">Grace Atieno</p>
            <p className="lp-ticket-qty">20</p>
            <p className="lp-ticket-unit">× 60 kg bags of green coffee</p>
            <dl className="lp-ticket-lines">
              <div>
                <dt>Signed by</dt>
                <dd>Grace and the collector</dd>
              </div>
              <div>
                <dt>Value at the farmer price</dt>
                <dd className="num">$1,000</dd>
              </div>
              <div className="lp-paid">
                <dt>Paid at the gate, 50%</dt>
                <dd className="num">$500</dd>
              </div>
              <div>
                <dt>Paid when the buyer accepts</dt>
                <dd className="num">$500</dd>
              </div>
            </dl>
          </article>
          <figcaption className="fine">An example receipt. Every real one is recorded publicly on Cardano.</figcaption>
        </figure>
      </section>

      <section className="lp-band lp-problem" aria-labelledby="lp-problem">
        <h2 id="lp-problem">Farmers wait to be paid, so they sell to whoever pays first</h2>
        <p className="lp-intro">
          A co-op collects from its members today but is paid by its buyer weeks later. Without cash to cover
          that gap, it makes farmers wait. Middlemen don't, and they buy at lower prices.
        </p>

        <figure className="lp-wait">
          <figcaption>Days from delivery to payment for coffee growers in Nicaragua</figcaption>
          <div className="lp-bar-row">
            <span className="lp-bar-label">Fair trade co-op, paid in full</span>
            <span className="lp-bar lp-bar-coop" style={{ width: `${(41 / 41) * 100}%` }}>
              <span className="num">about 41 days</span>
            </span>
          </div>
          <div className="lp-bar-row">
            <span className="lp-bar-label">Local middleman</span>
            <span className="lp-bar lp-bar-middle" style={{ width: `${(9 / 41) * 100}%` }}>
              <span className="num">about 9 days</span>
            </span>
          </div>
          <p className="lp-wait-note fine">
            <Source href={SOURCES.peri}>UMass PERI, working paper 357</Source>
          </p>
        </figure>

        <div className="lp-facts">
          <p>
            <strong className="num">35%</strong> of farmers at one co-op in Meru, Kenya, borrowed money while
            they waited to be paid. <Source href={SOURCES.decibels}>60 Decibels</Source>
          </p>
          <p>
            <strong>Up to six weeks</strong> is how long dairy farmers in Ireland said they waited for milk
            payments, before Glanbia piloted paying twice a month. <Source href={SOURCES.tirlan}>Tirlán</Source>
          </p>
          <p>
            <strong>Late payment</strong> was linked with more side-selling among Ethiopian co-op members, and
            trust in co-op leaders with less. <Source href={SOURCES.ethiopia}>Springer, 2023</Source>
          </p>
        </div>

        <div className="lp-two">
          <div>
            <h3>Co-ops are short of working capital</h3>
            <p>
              In Rwanda and Burundi, researchers found that without pre-financing, farmers turn to middlemen who
              pay up front, and co-op membership is worth less to them.{" "}
              <Source href={SOURCES.msu}>Michigan State University</Source>
            </p>
            <p>
              Buyers could close the gap by paying part of the price early, and many already do. They hold back
              because money paid in advance can disappear before it reaches a farmer.
            </p>
          </div>
          <div>
            <h3>Money leaks where nobody can see it</h3>
            <p>
              Co-ops lose money to names on the books who never farmed, to scales that read light, to officials
              who skim, and to accounts that members never get to see. Each of these takes from the farmer first.
            </p>
          </div>
        </div>
      </section>

      <section className="lp-how" id="lp-how" aria-labelledby="lp-how-title">
        <h2 id="lp-how-title">How an order works</h2>
        <p className="lp-intro">
          The money sits in an escrow on Cardano, not in anyone's account. Only the rules written into the order
          can release it.
        </p>
        <ol className="lp-steps">
          <li>
            <h3>The buyer locks the full price</h3>
            <p>
              The co-op drafts the order: product, prices, quantity, deadline and the farmers who will supply it.
              The buyer and the co-op board both sign, and the buyer's payment goes into escrow.
            </p>
          </li>
          <li className="lp-step-money">
            <h3>The farmer delivers and is paid an advance</h3>
            <p>
              At the farm gate, the collector and the farmer both sign a receipt for what was delivered. If the
              order has an advance, the farmer's share is paid to them in that moment.
            </p>
          </li>
          <li>
            <h3>The co-op ships to the buyer</h3>
            <p>The buyer weighs and grades the goods on arrival, then agrees the accepted quantity with the board.</p>
          </li>
          <li>
            <h3>Everyone is paid at once</h3>
            <p>
              One payment settles the order: each farmer's balance, the co-op's margin, a 1% platform fee, and
              any unused deposit back to the buyer. If the two sides disagree, the arbiter named in the order
              decides with one of them.
            </p>
          </li>
        </ol>
      </section>

      <section className="lp-advance" aria-labelledby="lp-advance-title">
        <div className="lp-advance-copy">
          <h2 id="lp-advance-title">Each order sets how much farmers are paid on delivery</h2>
          <p>
            Most co-ops that pay well already work this way. Farmers get an advance when they deliver and the
            rest once the produce is sold, a model known as pooling in grain, dairy and coffee.{" "}
            <Source href={SOURCES.usda}>USDA</Source>
          </p>
          <p>
            Farmgate makes the advance a setting on every order, from 0% to 100%, and the escrow enforces it.
            The buyer's risk is never more than the advances already paid, and both sides see that figure before
            they sign.
          </p>
          <p className="fine">
            Lenders already back this: Shared Interest pre-finances up to 80% of a confirmed order, usually 60%
            for commodities. <Source href={SOURCES.sharedInterest}>Shared Interest</Source>
          </p>
        </div>

        <div className="lp-dial">
          <p className="lp-dial-q" id="lp-dial-q">
            Try it on a $1,000 delivery
          </p>
          <div className="lp-dial-options" role="group" aria-labelledby="lp-dial-q">
            {SETTINGS.map((s) => (
              <button key={s.pct} type="button" aria-pressed={s.pct === pct} onClick={() => setPct(s.pct)}>
                <strong className="num">{s.pct}%</strong>
                <span>{s.name}</span>
              </button>
            ))}
          </div>
          <div className="lp-split" aria-hidden="true">
            <span className="lp-split-gate" style={{ width: `${pct}%` }} />
            <span className="lp-split-later" style={{ width: `${100 - pct}%` }} />
          </div>
          <dl className="lp-dial-figures" aria-live="polite">
            <div className="lp-gate">
              <dt>Paid at the farm gate</dt>
              <dd className="num">{dollars(atGate)}</dd>
            </div>
            <div>
              <dt>Paid when the buyer accepts</dt>
              <dd className="num">{dollars(later)}</dd>
            </div>
            <div>
              <dt>Buyer's money at risk before delivery</dt>
              <dd className="num">{dollars(atGate)}</dd>
            </div>
          </dl>
          <p className="lp-dial-note">{chosen.note}</p>
        </div>
      </section>

      <section className="lp-guard" aria-labelledby="lp-guard-title">
        <h2 id="lp-guard-title">Nobody can move the money anywhere else</h2>
        <p className="lp-intro">
          Payouts can only go to the farmers listed on the order, the co-op, the buyer and the fee address. Not
          even co-op officials, or we, can send it anywhere else.
        </p>
        <table className="lp-table">
          <thead>
            <tr>
              <th scope="col">The risk</th>
              <th scope="col">What stops it</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Farmers who don't exist</th>
              <td>Only farmers approved by the board and listed on the order can be paid by it.</td>
            </tr>
            <tr>
              <th scope="row">Short weights at the gate</th>
              <td>The farmer and the collector both sign each receipt. Final pay follows what the buyer accepts.</td>
            </tr>
            <tr>
              <th scope="row">Officials taking a cut</th>
              <td>Every payout needs several board members to sign, never one person alone.</td>
            </tr>
            <tr>
              <th scope="row">Pre-finance spent elsewhere</th>
              <td>The buyer's money stays in escrow, not in the co-op's account, until it is paid out.</td>
            </tr>
            <tr>
              <th scope="row">A buyer who takes the goods and keeps the money</th>
              <td>The buyer pays in full before collection, and can't take it back once farmers have delivered.</td>
            </tr>
            <tr>
              <th scope="row">Books nobody can check</th>
              <td>Every receipt and payment is public. A farmer can look up their own line.</td>
            </tr>
          </tbody>
        </table>
        <p className="lp-limit">
          <strong>What it can't do.</strong> The chain can't see coffee or grain. A farmer and a collector who
          collude can sign for produce that isn't there. But the order pays out on what the buyer accepts, so a
          false receipt costs the co-op's margin, and it stays in the record for everyone to see.
        </p>
      </section>

      <section className="lp-ethos" aria-labelledby="lp-ethos-title">
        <h2 id="lp-ethos-title">What we stand for</h2>
        <div className="lp-ethos-body">
          <div>
            <h3>Farmers first</h3>
            <p>
              The people who grow the food carry the most risk and wait the longest. We judge every decision by
              whether it leaves a farmer better off than selling at the gate for cash. An advance, once paid, is
              never taken back.
            </p>
          </div>
          <div>
            <h3>Money goes where it was promised</h3>
            <p>
              When a buyer pays for an order, that money belongs to the people on it. We built Farmgate so that no
              one, ourselves included, holds a key that can send it anywhere else.
            </p>
          </div>
          <div>
            <h3>Everything in the open</h3>
            <p>
              Trust in a co-op grows when members can see the books. Every receipt and every payment is public,
              so a farmer doesn't have to take anyone's word for what they're owed.
            </p>
          </div>
          <div>
            <h3>Built on shared ground</h3>
            <p>
              Farmgate runs on Cardano, a public blockchain, and uses IOG's open ContractsLibrary for its wallets
              and board approvals. Our own code is open too. Orders can be priced in a stablecoin, so farmers
              don't carry the swings of a crypto price.
            </p>
          </div>
        </div>
      </section>

      <section className="lp-doors" aria-labelledby="lp-doors-title">
        <h2 id="lp-doors-title">Find your part of the trade</h2>
        <div className="lp-door-list">
          <a className="lp-door" href="#/coop">
            <h3>I run a co-op</h3>
            <p>Draft an order with your buyer, register your farmers, record deliveries and pay advances.</p>
            <span className="lp-door-go">Go to the co-op page</span>
          </a>
          <a className="lp-door" href="#/buyer">
            <h3>I buy from co-ops</h3>
            <p>Review an order, lock the price in escrow, and accept the delivery when it arrives.</p>
            <span className="lp-door-go">Go to the buyer page</span>
          </a>
          <a className="lp-door" href="#/farmer">
            <h3>I'm a farmer</h3>
            <p>See your receipts, what you've been paid, and what is still to come.</p>
            <span className="lp-door-go">Go to the farmer page</span>
          </a>
        </div>
      </section>

      <section className="lp-business" aria-labelledby="lp-business-title">
        <div>
          <h2 id="lp-business-title">How Farmgate earns</h2>
          <p>
            A 1% fee on each order that settles, taken from the accepted value and written into the order itself.
            Nothing is charged on a refund or a cancelled order. Co-ops will later be able to subscribe for
            tools that run their whole season.
          </p>
        </div>
        <div>
          <h2>What comes next</h2>
          <p>
            A fund that pays farmer advances against escrowed orders, so buyers don't have to pre-finance, and
            investors earn interest when the order settles. Lending against confirmed orders already works:
            it is what Shared Interest does.
          </p>
          <p>
            Many smallholders don't have a phone wallet. We plan cards that hold a farmer's key, tapped on the
            collector's phone to sign the receipt.
          </p>
        </div>
      </section>

      <section className="lp-band lp-close" aria-labelledby="lp-close-title">
        <h2 id="lp-close-title">Pay farmers on the day they deliver</h2>
        <p>Draft an order and send it to your buyer to review. Farmgate runs on Cardano's test network today.</p>
        <div className="lp-actions">
          <a className="button lp-close-go" href="#/coop">
            Open an order as a co-op
          </a>
          <a className="button lp-close-alt" href="#/buyer">
            I'm a buyer
          </a>
        </div>
      </section>
    </div>
  );
}
