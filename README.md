# Farmgate

**The buyer pays up front. The farmer is paid at the gate.**

Farmgate is an escrow on Cardano for farmer co-operatives and the buyers they sell to. A buyer pre-finances an order by locking its full value in a smart contract. When a farmer delivers produce to the co-op, part of their pay is released on the spot. When the buyer confirms what arrived, the rest is settled automatically: farmers, the co-op, the buyer's unused deposit and a 1% platform fee, each paid in the same transaction.

It works for any produce a co-op collects: coffee, cocoa, grain, milk, honey or anything else counted in units.

**Try it:** [farmgate.duncandlb.workers.dev](https://farmgate.duncandlb.workers.dev), on the Cardano **preprod** test network, with a wallet such as [Lace](https://www.lace.io).

---

## A real order on preprod

On 13 December 2026 a co-op called Mel de Moz ran a complete order for up to 100 kg of honey through Farmgate on preprod. Five separate wallets took part: the buyer, two board members (Steve and Abdul, 2 of 2) and two farmers. The buyer paid 10 ADA a kilo, farmers got 8 ADA a kilo, and the advance was 50%.

| Step | What happened | Transaction |
|---|---|---|
| Board set up | Steve and Abdul, both needed to approve | [8a9b5c32…](https://preprod.cardanoscan.io/transaction/8a9b5c32de144e7dabb5851bae340284415103f1fa2bed641fb1b6da30787d57) |
| Order rules published | The buyer puts the order's scripts on chain | [1905d104…](https://preprod.cardanoscan.io/transaction/1905d104b122a435091095073880a6282a5e3fd3ff1b238b8495ab5215ff19a8) |
| Order opened | Signed by the buyer, Steve and Abdul | [b820358f…](https://preprod.cardanoscan.io/transaction/b820358fd16c8606a271deb2401b007b1d9c99311a6e0cf2f858559a8442a86d) |
| Deposit | The buyer locks 1,000 ADA in the order | [f502d7ac…](https://preprod.cardanoscan.io/transaction/f502d7aca7c8259a1182605f2bc431da041413f82ad884282d982c788444645f) |
| Farm-gate receipt | Duncan delivers 20 kg and is paid 80 ADA on the spot | [47008e29…](https://preprod.cardanoscan.io/transaction/47008e29df345740e9dca7e9cf832e5f72e0911b01c11663838272766067aa03) |
| Settlement | 20 kg accepted: Duncan 80 ADA, co-op 38 ADA, Farmgate 2 ADA, buyer 805 ADA back | [fbe63389…](https://preprod.cardanoscan.io/transaction/fbe63389ada04ddc6f160f6a535828fc45876d5649534e88a374a1e4a00fced3) |

That order's smart wallet lived at [`addr_test1wpdc2lhr6hd5nwezdu…`](https://preprod.cardanoscan.io/address/addr_test1wpdc2lhr6hd5nwezdunmqt00yl7pvuvvl6mkm34n4vu6wvssqezp0) while it was open. The order token was burned at settlement, so the order is closed for good.

## The problem

A co-op buys produce from its farmers and sells it on to a buyer. Farmers want to be paid when they hand the produce over. The buyer pays the co-op weeks later. In between, the co-op needs cash it often doesn't have, so farmers either wait or sell to middlemen who pay faster but less. In one study of Nicaraguan coffee, fair trade co-ops paid growers in full after about 41 days, while local middlemen paid within about 9.

Pooling the money with a co-op also asks everyone to trust whoever holds it: weighing at the gate, how buyer money is spent, and who decides the final split. The [research notes](docs/research/2026-12-11-coop-payment-models.md) cover how real co-ops handle this today.

## How Farmgate fixes it

- **The buyer's money is there from day one.** It sits in escrow, not with the co-op, and can only go to the farmers, the co-op, Farmgate's fee address or back to the buyer.
- **The advance is a setting on each order.** At 50%, a farmer gets half the farmer price at the gate. At 0%, everyone is paid after the sale. The buyer sees exactly how much is at risk before they sign.
- **Every receipt is signed twice.** The farmer and the co-op's collector both sign each delivery, so neither can invent produce.
- **No single person controls the money.** The co-op is its board, and any step that moves money needs the board's agreed number of signatures (for example 2 of 3).
- **Disputes have a referee.** If the buyer and the co-op can't agree how much was accepted, an arbiter decides with one of them. The arbiter can never act alone.
- **The books are public.** Every receipt and payment is on the chain, where any farmer can check them.

## How an order works

```mermaid
sequenceDiagram
    autonumber
    actor Coop as Co-op board
    actor Buyer
    participant Escrow as Order escrow (Cardano)
    actor Farmer
    participant Fee as Farmgate

    Coop->>Buyer: Proposal link: product, prices, advance %, farmers, deadline
    Buyer->>Escrow: Opens the order (buyer and board sign)
    Buyer->>Escrow: Deposits the full order value
    loop Each delivery at the farm gate
        Farmer->>Escrow: Receipt signed by farmer, collector and board
        Escrow-->>Farmer: Advance paid on the spot
    end
    Buyer->>Escrow: Confirms how much was accepted (buyer and board sign)
    Escrow-->>Farmer: The rest of each farmer's pay
    Escrow-->>Coop: The co-op's margin
    Escrow-->>Fee: 1% platform fee
    Escrow-->>Buyer: Any unused deposit
```

An order moves through a few stages. Before any produce is collected, the buyer and the board can cancel and the buyer gets everything back. Once collection starts, the only way out is settlement, which always runs the same payment formula.

```mermaid
stateDiagram-v2
    [*] --> Proposed: Co-op drafts the order
    Proposed --> Open: Buyer and board sign
    Open --> Collecting: Buyer deposits the order value
    Open --> Refunded: Buyer and board cancel
    Collecting --> Collecting: Farm-gate receipt, advance paid
    Collecting --> Refunded: Cancelled before any delivery
    Collecting --> Settled: Buyer and board agree the accepted amount
    Collecting --> Settled: Or the arbiter and one side decide it
    Settled --> [*]
    Refunded --> [*]
```

## Where the money goes

Take an order of 1,000 bags of green coffee. The buyer pays 10 ADA a bag, farmers get 8 ADA a bag, and the advance is 50%.

| When | Who | Amount |
|---|---|---|
| Buyer deposits | Escrow | 10,000 ADA |
| Each delivery, at the gate | Farmers | 4 ADA a bag, 4,000 ADA in all |
| Settlement, 1,000 bags accepted | Farmers | the other 4,000 ADA |
| | Farmgate fee, 1% | 100 ADA |
| | Co-op margin | 1,900 ADA |
| | Buyer's unused deposit | nothing left over in this case |

```mermaid
flowchart LR
    B[Buyer deposits 10,000 ADA] --> E[(Order escrow)]
    E -- at the gate --> F1[Farmers: 4,000 ADA advance]
    E -- at settlement --> F2[Farmers: 4,000 ADA balance]
    E -- at settlement --> C[Co-op: 1,900 ADA]
    E -- at settlement --> P[Farmgate: 100 ADA]
    E -- at settlement --> R[Buyer: anything unused]
```

If the buyer accepts fewer bags, the farmers keep every advance they were paid, the co-op's share takes the loss first, and the buyer gets back the deposit for what was rejected. Orders can be priced in ADA or in a stablecoin, so farmers don't carry ADA price risk. On preprod, the app hands out a worthless test dollar (tUSD) to try this.

## How it's built

```mermaid
flowchart TB
    subgraph Browser
        App[Farmgate web app<br/>React, MeshJS]
        Wallet[Wallet: Lace or Eternl]
    end
    subgraph Cloudflare
        Worker[Worker: serves the app,<br/>forwards chain requests]
    end
    Demeter[Demeter<br/>Blockfrost-compatible API]
    subgraph Cardano[Cardano preprod]
        SW[Smart wallet, one per order<br/>ContractsLibrary]
        Settings[Co-op board settings<br/>ContractsLibrary]
        Allow[Recipient and deposit allow-lists<br/>ContractsLibrary]
        Admin[order_admin<br/>open, settle, refund]
        Rules[order_rules<br/>receipts, advances, payouts]
    end

    App <--> Wallet
    App --> Worker --> Demeter --> Cardano
    SW --> Settings
    SW --> Allow
    SW --> Admin
    SW --> Rules
```

Each order is its own smart wallet from IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library). The library supplies the wallet, the co-op's board settings, and the allow-lists for who may receive money and which token may be deposited. Farmgate adds two scripts of its own:

- **`order_admin`** replaces the wallet's usual admin with rules instead of a person. It opens an order (checking the buyer and the board agree, and that the 1% fee goes to Farmgate), settles it with the payment formula, and refunds it.
- **`order_rules`** guards each step in between: who must sign a receipt, how much advance leaves the escrow and to whom, and the running tally of what each farmer has delivered and been paid.

Because every order gets its own scripts, built from that order's terms, there's no single contract address. Each order page in the app lists its addresses and script hashes under **Technical details**.

| Folder | What's in it |
|---|---|
| [`on-chain/`](on-chain/) | The Aiken validators and their tests |
| [`off-chain/`](off-chain/) | TypeScript that builds every transaction, with unit and devnet tests |
| [`frontend/`](frontend/) | The web app and the Cloudflare Worker |
| [`devnet/`](devnet/) | A local throwaway Cardano chain for testing |
| [`docs/`](docs/) | The design, the research and a glossary |

## Run it yourself

You'll need [just](https://just.systems), [Node.js](https://nodejs.org) 22 or newer and [Aiken](https://aiken-lang.org) 1.1.

1. Copy the settings file and fill it in:

   ```bash
   cp .env.example .env
   ```

   Add a preprod Blockfrost key from [Demeter](https://demeter.run) as `DEMETER_API_KEY`, and the endpoint it shows as `DEMETER_ENDPOINT`. Keep `FEE_ADDRESS` as it is. `.env` is never committed.

2. Start the app:

   ```bash
   just frontend
   ```

   Then open http://localhost:5173 in a browser that has a Cardano wallet set to preprod with some test ADA from the [faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

### Tests

```bash
just test
```

This builds the contracts, then runs the on-chain tests, the off-chain tests, the app's tests and the devnet tests in turn. Each on-chain rule has its own test that fails when the rule is switched off, so a passing suite means every rule is actually checked. To run the devnet tests against a local chain you leave running:

```bash
just -f devnet/Justfile dev
```

### Deploying the site

```bash
just -f frontend/Justfile deploy
```

This needs a Cloudflare account signed in with `npx wrangler login`, and the Demeter key stored as a Cloudflare secret (`npx wrangler secret put DEMETER_API_KEY`). The key stays in the Worker and never reaches the browser.

## Trying a full order

You can play every part from one wallet: every role starts out as your own address. To see several people signing, use several wallet accounts:

1. **Co-op:** set up the board, then draft an order and copy the link for the buyer.
2. **Buyer:** open the link, read the plain summary, and pre-finance the order. Then deposit.
3. **Co-op:** record a delivery. The farmer and the board sign the receipt, and the farmer's advance arrives straight away.
4. **Buyer:** confirm what you accept and settle. Everyone is paid in one transaction.

When a step needs someone else's signature, the app gives you a link to send them. To switch person, pick the account in Lace and click **Change account** in the app. If the app still shows the old account, Lace is keeping this site tied to it: remove the site under Lace's **Settings → Authorised DApps**, then connect again.

## What's next

- **An investor pool.** Investors fund farmer advances against confirmed orders and are repaid with interest at settlement, so even buyers who can't pay up front can trade through Farmgate. Each settled order already builds the co-op an on-chain repayment record.
- **Mainnet.** A security review, Farmgate's mainnet fee key, and a production stablecoin.
- **Deposits under 100%**, once the investor pool can cover the difference.

## Learn more

- [Protocol specification](spec/farmgate-escrow.md): every transaction, what its contract checks, and the guarantees they add up to
- [Design](docs/superpowers/specs/2026-12-10-farmgate-escrow-design.md): actors, rules, the payment formula and the threats each rule answers
- [Co-op payment research](docs/research/2026-12-11-coop-payment-models.md): how real co-ops pay farmers today
- [Glossary](docs/learning/glossary.md): Cardano terms used in this project, in plain words

## Team

- **Duncan Bannister** ([@DuncanBannister](https://github.com/DuncanBannister)): design, smart contracts, web app and the preprod deployment

Built for the Cardano DevX Hackathon 2026 with [Aiken](https://aiken-lang.org), [MeshJS](https://meshjs.dev), IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library) and [Yaci DevKit](https://devkit.yaci.xyz). Started from a [cardano-init](https://github.com/input-output-hk/cardano-init) template.
