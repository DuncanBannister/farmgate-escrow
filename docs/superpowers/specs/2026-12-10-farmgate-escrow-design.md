# Farmgate Escrow: Design

Status: draft for approval · 2026-12-10
Context: Cardano DevX Hackathon 2026 (hack 10–13 Dec, submission 13 Dec 18:00 UTC; pitch 14–15 Dec).

## 1. Intent: why this exists

Agricultural co-ops buy produce from many farmers and sell it in bulk to a
buyer (a packer, processor, exporter or retailer). Farmgate Escrow is
**produce-agnostic**: honey, coffee, grain, fruit, milk or anything else a
co-op aggregates. Nothing on-chain knows what the produce is; each order just
names a product and a unit of measure. In the real world, farmers expect to be paid **when the co-op
collects their produce**. The co-op, however, is only paid by its buyer
**later**, when the produce is delivered and accepted.

That gap is a **working-capital problem**. Co-ops without cash either make
farmers wait or lose them to middlemen who pay cash at lower prices. Buyers
could close the gap by paying part of the price up front ("pre-finance"). Many
buyers already do. Fair trade buyers must pre-pay at least 50% of an order if
the producer group asks, and lenders such as Shared Interest pre-finance
60–80% of confirmed orders. But buyers hesitate because pre-paid money can
disappear inside the co-op. Research and sources:
[`docs/research/2026-12-11-coop-payment-models.md`](../../research/2026-12-11-coop-payment-models.md).

The second problem is **trust**: co-ops lose money to ghost farmers, weighing
fraud, officials skimming and opaque books.

**Farmgate Escrow** fixes both with **buyer pre-finance held in on-chain
escrow**:

- The buyer locks the order's full price in a per-order escrow.
- When produce is collected, an **advance** goes straight from the escrow to
  each farmer. The release needs the farmer **and** the co-op collector to
  sign the collection receipt.
- When the buyer accepts delivery, the escrow pays each farmer's balance, the
  co-op's margin and the platform fee, and returns any unused deposit to the
  buyer.
- Money can only ever go to the registered farmers, the co-op, the buyer or
  the platform fee address. No individual can take it.

**Headline feature: the advance setting.** Every order has an `advance_pct`
that sets the trade-off between farmer cash flow and buyer risk. The escrow
enforces it either way.

| Setting | Real-world model it matches | Farmers | Buyer |
|---|---|---|---|
| **0%** | Pay after sale | Paid in full only when the order settles | No pre-finance risk |
| **30–60%** | Pooling: advance on delivery, final payment after sale (the norm in grain, dairy and coffee co-ops) | Cash at the farm gate, balance at settlement | At risk for at most the advances paid, shown up front |

Research shows that slow payment pushes farmers to side-sell to middlemen.
The setting lets each order pick its point on that curve, and the frontend
shows it as a first-class choice when an order opens. *(Decided with Duncan:
show this as a feature.)*

**The hackathon brief: "Build a business, not a demo."**

- *Who pays:* co-ops and their buyers.
- *How it earns:* a protocol fee on every settled order, enforced on-chain.
- *Why now:* the brief names "Business smart accounts" and "Multisig &
  treasury" as Cardano gaps. This is a concrete business use of both.

## 2. Goals, non-goals, anti-goals

**Goals (hackathon MVP)**
1. A buyer can open an order and lock its full price in escrow.
2. A co-op can record a collection from a registered farmer. The farmer and
   the collector both sign it, and the farmer's advance (if the order has one)
   is paid immediately.
2b. The demo shows the same flow at **0%** (pay after sale) and at **50%**
   (pooling), so the advance setting is visible as a feature.
3. The buyer and the co-op board (or the arbiter, in a dispute) settle the
   order on the accepted quantity, which pays out everything: farmer balances,
   co-op margin, platform fee and the buyer's unused deposit.
4. Safe exits: a full refund to the buyer if nothing was collected by the
   deadline, and a cancel before any collection (buyer and board both sign).
5. Every judged requirement is met:
   - validators run on **preprod**, with addresses and policy IDs in the README;
   - `just build` and `just test` pass, including devnet end-to-end tests;
   - tests cover our own validators;
   - the frontend runs with one command (`just frontend`);
   - `.env.example` is present;
   - the pitch PDF is in the repo.
6. Visibly built **on ContractsLibrary** (smart wallet + settings + reference
   delegated scripts), extended where the library stops.

**Non-goals (for now)**
- **Option B, the investor liquidity pool.** See §8. It is the later-stage
  investment and growth story, pitched as the roadmap, not built.
- Stablecoin settlement: built. Each order names its currency (see §6).
- Partial deliveries over several shipments per order. MVP: one delivery and
  one acceptance per order.
- Identity checks for farmers beyond board approval, mobile/SMS interfaces and
  fiat on/off-ramps. These go in the pitch as real-world rollout items.
- Mainnet.

**Anti-goals (failure even if it "works")**
- Any party, the platform included, can move escrowed funds to an address
  outside the order's allow-list.
- An admin or "escape hatch" key that can drain an order. The library's
  default `Close` behaviour is exactly this, and we must close that hole.
- Farmers end up worse off than cash-on-collection: an advance that can be
  clawed back from them, or one that depends on the buyer's goodwill.
- Rules that only the frontend enforces instead of the validators.

## 3. Actors

| Actor | Role |
|---|---|
| **Buyer** | Opens the order, funds the escrow, accepts delivery (or disputes). |
| **Co-op** | Registers farmers, runs collections, delivers to the buyer. Governed by its **board**. |
| **Co-op board** | M-of-N keys that co-sign every payout from an order (anti-skimming floor). |
| **Collector** | A co-op agent at the farm gate who measures, grades and co-signs the collection receipt. |
| **Farmer** | Delivers produce, co-signs their own collection receipt, receives advance and balance. |
| **Arbiter** | Neutral party named in the order; can resolve a dispute together with one other party. |
| **Platform** | Us. Receives the protocol fee. Has **no** power over funds. |

## 4. The order life cycle (the economics)

**Order terms** are fixed when the order opens, and are immutable:

- `product` and `unit`: display labels only, e.g. "raw honey" and "kg", or
  "green coffee" and "60 kg bag". The validators treat quantities as whole
  numbers of `unit` and never interpret the labels;
- buyer, co-op and arbiter keys;
- the platform fee address: always **Farmgate's own key**
  (`platform_fee_pkh`). The contract refuses to open an order whose fee goes
  anywhere else (decided 13 Dec: the co-op used to fill this in itself, so a
  co-op and buyer could have paid the fee to themselves);
- `buyer_price_per_unit`: what the buyer pays the co-op;
- `farmer_price_per_unit`: what the co-op pays farmers;
- `max_units`;
- `advance_pct`: any whole percentage from **0 to 100**. The frontend
  suggests 0%, 30% and 50%, and defaults to **50%**, matching the fair trade
  minimum. *My call on the default.*
- `fee_bps`: exactly **100**, i.e. 1% (`platform_fee_bps`), checked at
  opening;
- `deadline`;
- the list of **registered farmers** for this order (their payout addresses).

The co-op's margin is the spread between the two prices.

Steps:

1. **Open.** The co-op drafts the order terms, including the farmer list. The
   buyer funds the order with `max_units × buyer_price_per_unit` (ADA). The open
   transaction needs **both the buyer and the board (M-of-N) to sign**,
   enforced by `order_admin` when the wallet NFT is minted.
   - The farmer list is **fixed for the life of the order**. A farmer who
     isn't on it can't be paid by this order; the co-op opens a new order
     instead.
   - This is my call. Adding farmers mid-order would need the admin to
     rewrite the allow-list, which reopens the drain hole.
2. **Collect** (repeat per farmer delivery). This releases an advance of
   `units × farmer_price_per_unit × advance_pct` to that farmer, and records the
   receipt `(farmer, units, grade)` in the order state.
   - The farmer and the collector sign the receipt.
   - The board floor (M-of-N) also signs.
   - Rules: the farmer is registered on this order; total collected units ≤
     `max_units`; one receipt can never be paid twice.
   - At **0%** no money moves. The receipt is still signed and recorded,
     because it is the farmer's on-chain proof of delivery and the basis of
     their share at settlement.
3. **Deliver** happens off-chain: the co-op ships to the buyer.
4. **Settle.** This is the **only** way an order that has had collections can
   end. Every ending runs the same formula, so farmers always receive their
   formula entitlement and the fee is always charged. An `accepted_units`
   (≤ collected units) is fixed by **one** of:
   - **Agreement:** the buyer **and** the board (M-of-N) sign it, after the
     buyer measures and grades on arrival. *(Decided with Duncan: the buyer
     cannot set it alone.)*
   - **Dispute:** the arbiter **and** either the buyer or the board sign it.

   Settlement is paid in that transaction or in a short series of
   transactions (see §7):
   - **Each farmer** gets their final entitlement minus the advance already
     paid. The entitlement is their share of `accepted_units × farmer_price_per_unit`,
     pro-rata to their collected units.
     - If the buyer accepted less than was collected, the shortfall is shared
       pro-rata.
     - A balance never goes below zero. Advances are never clawed back from
       farmers. The co-op's share absorbs the loss first, floored at 0.
       *(Open, see §9b: who bears any loss beyond the co-op's
       share. MVP default: the buyer's refund is reduced.)*
   - **Platform fee** = `accepted_units × buyer_price_per_unit × fee_bps / 10000`.
   - **The co-op** gets `accepted_units × buyer_price_per_unit` minus the farmer
     payouts minus the fee.
   - **The buyer** gets back `(max_units − accepted_units) × buyer_price_per_unit`.
   - The order closes, and the wallet NFT is burned.
5. **Other exits**, enforced by our admin script (§5):
   - **No-show refund:** after `deadline`, if *no* collection was ever paid,
     anyone may close and **all** funds go to the buyer. No fee.
   - **Cancel before collection:** the buyer and the board both sign, and all
     funds go to the buyer. No fee.
   - *Deliberately absent:*
     - Free-form "split as we agree" closes. They could leave farmers with
       only their advance, and could dodge the fee.
     - An automatic deadline refund after collections started. Otherwise a
       buyer could receive the produce, sit on it and claw back the balance.
   - Once produce has moved, only Settle can end the order.
   - **"Board" always means the M-of-N members from the co-op's settings.**
     The library's `Close` skips that check, so `order_admin` reads the
     settings UTxO (as a reference input) and enforces M-of-N itself on every
     path that needs the board.

**Fraud and corruption controls, and where each is enforced**

| Leak | Control | Enforced by |
|---|---|---|
| Ghost farmers | Payouts only to farmers registered on the order (registering needs board sign-off) | Allow-list + `order_rules` |
| Weighing fraud | Receipt needs farmer **and** collector signatures; final pay is based on buyer-accepted units | `order_rules` |
| Official skimming | Every payout needs M-of-N board signatures | Smart wallet floor (settings) |
| Diverting pre-finance | Funds held in escrow, not by the co-op; only allow-listed recipients | Smart wallet + allow-list |
| Platform / admin drain | Admin is a script with only the exits above | `order_admin` |
| Buyer non-payment | Buyer paid in full up front | Order design |
| Buyer claw-back after receiving goods | No deadline refund once collections began; accepted units need the board's or the arbiter's agreement | `order_admin` |
| Fee or farmer bypass via side deals | Every post-collection ending runs the settlement formula | `order_admin` + `order_rules` |
| Co-op and buyer open an order that pays the fee to themselves, or at 0% | Opening checks the fee goes to Farmgate's key at exactly 1% | `order_admin` (`terms_valid`) |
| Opaque books | Every receipt and payout is public on-chain | Ledger |

**Honest limit, to state in the pitch:** the chain cannot see produce. A colluding
farmer and collector can sign for quantities that don't exist. The mitigation is
that final settlement follows **buyer-accepted** units, so fake quantities come out of
the co-op's margin, and the receipt history makes repeat offenders visible.

## 5. Architecture: composing ContractsLibrary

**One smart wallet per order.** One settings instance per co-op.

| Piece | Source | Purpose |
|---|---|---|
| `smart_wallet` (mint/spend) | **Library, as-is** | The order's escrow UTxO and its NFT. Enforces the board M-of-N floor on every spend and runs our delegated scripts. |
| `settings` | **Library, as-is** | The co-op's board `members` and `threshold`, shared by all of that co-op's orders. Board changes apply without redeploying. |
| `full_recipient_allow_list` | **Library, as-is** (delegated spender) | Value may only leave to: the registered farmers, the co-op, the buyer, the platform fee address (and the tx payer's change address, which must be one of those). |
| `asset_deposit_allow_list` | **Library, as-is** (delegated depositor) | Only ADA may be deposited. |
| `order_rules` | **Ours**, stateful delegated spender (withdraw-0) | The economics in §4: who must sign which step, advance and settlement amounts, receipt bookkeeping, no double payment, the fee. Its state lives in the wallet datum's `spenders` entry. |
| `order_admin` | **Ours**, withdraw-0 script used as the wallet's **admin credential** | Authorises `Mint` (open: buyer + board), and `Close` only via Settle, the no-show refund or cancel-before-collection. **Never** authorises `UpdatePermissions`. Replaces the library's "admin can drain" escape hatch. |

On- and off-chain bindings follow the project's golden rules:
- The Aiken build writes `blueprint/plutus.json`.
- Off-chain code uses `@contracts-library/meshjs` (0.2.0) for library pieces,
  and the blueprint for ours.
- Our validators may import the library's Aiken predicates
  (`contracts-library-aiken` v0.2.0) where useful.

**Frontend.** A small web app on preprod (CIP-30 wallets: Lace, Eternl and
similar), with three views:
- **Buyer:** open order, accept, dispute.
- **Co-op:** register farmers, record a collection, view the ledger.
- **Farmer:** see receipts and payments.

## 6. Decisions made, and calls I made (flagged for review)

Decided with Duncan:
- Real-world model: pay farmers at collection, funded by **buyer
  pre-finance** (Option A). Option B is roadmap only.
- Build on ContractsLibrary, as the hackathon advises.
- Fraud and corruption prevention is a first-class goal.
- **Produce-agnostic:** any product and unit of measure, not honey-specific.
- **The advance is a per-order setting (0% = pay after sale)**, and it is
  shown as a headline feature.
- **Accepted quantity is set by the buyer and the board together** (or the
  arbiter in a dispute), never by the buyer alone.

**My calls (correct me if wrong):**
- The frontend defaults `advance_pct` to 50%.
- **The buyer deposits 100% up front in the MVP.** A partial deposit with a
  top-up at settlement is a roadmap item; Option B is what really removes the
  need.
- The platform fee is charged on every Settle (agreement or dispute), never
  on the no-show refund or cancel-before-collection.
- The co-op's settings instance is governed by the board itself. Board
  changes apply to live orders; we don't snapshot the board per order. This
  is an accepted risk to name in the pitch, and the price of using the
  library's `Spend` unmodified.
- Default platform fee 1%, taken only on accepted value.
- The buyer deposits for `max_units`; the unused part is refunded at acceptance.
- **Each order names its currency**: ADA, or one token such as a stablecoin
  (policy id and asset name, stored in the order terms). Advances, the
  fully-funded check, settlement and refunds are all counted in it; the
  settlement formula is unchanged. The library's deposit allow-list admits
  only that token (an ADA order admits no token at all), and a token-priced
  wallet may not lose its own ADA during a collection. Payouts in a token
  carry the minimum ADA each output needs, paid by whoever submits the
  transaction. Decided with Duncan on 11 Dec, because farmers should not
  carry ADA price risk between collection and settlement. The preprod demo
  uses a clearly labelled test dollar token (tUSD); a real order would name
  a live stablecoin.
- Board members are the M-of-N floor. Buyer and farmer consent comes from
  `order_rules` requiring their signatures on specific steps, not from the
  floor.
- One settings instance per co-op, not per order.
- A cap on registered farmers per order (around 20) to keep datum and
  transaction size safe. The builder confirms the number on the devnet.

## 7. Left to the builder

- How `order_rules` lays out its state (receipts, per-farmer paid totals)
  inside its datum entry.
- Whether settlement fits in one transaction or needs a short series of
  spends. The library's `walletSpendParts` takes one `payoutAddress`, so
  paying many farmers may need extra outputs added to the builder, or
  several spends. **Verify early on the devnet.**
- How `order_admin` reliably identifies the order's wallet. The wallet's hash
  depends on the admin, so the admin can't take the wallet hash as a
  parameter. Candidate: read the policy that `Close` burns. **Verify early:
  this is the riskiest piece.**
- How several signers (farmer + collector + board) get the same transaction
  to sign in the frontend: passing unsigned CBOR between wallets, or a small
  relay.
- Test strategy details. Must include: Aiken unit tests for both custom
  scripts (all happy paths and every attack in the §4 table), and devnet end
  to end for open → collect → accept and each exit.
- Switching `.env` / config from `preview` to **preprod**, and removing the
  gift-card example.

## 8. Approaches considered

**Business model (how the working-capital gap gets funded)**
- **A. Buyer pre-finance in escrow. Chosen.** Matches an existing real
  practice; the escrow removes the buyer's main objection; small enough for
  3.5 days.
- **B. Investor liquidity pool. Noted for a later stage.**
  - Investors deposit stablecoins into a pool.
  - The pool funds farmer advances against a confirmed, escrowed buyer order.
  - When the buyer pays, the pool is repaid with interest.
  - Revenue: the spread between what borrowers pay and what investors earn.
  - It frees buyers from pre-financing, and is the investment and growth
    story for the pitch.
  - It needs pricing, default handling and pool accounting.
  - The library's event-triggered assets and vesting could serve as building
    blocks.
- **C. Co-op's own cash.** The status quo, and the problem.

**Implementation**
- **Compose the smart wallet + two custom scripts. Chosen.** Maximises the
  "uses ContractsLibrary correctly" judging criterion, reuses audited-style
  pieces (M-of-N, allow-lists), and adds clear new functionality.
- **A standalone custom escrow validator.** Simpler to reason about, but
  scores poorly on library use and re-implements multisig and allow-lists.
- **Library vesting.** Releases funds on a timetable, not on events like
  collection or acceptance. Rejected.

## 9. Risks

- **`order_admin` wallet identification and settlement transaction size** are
  unproven. Spike both first. If either fails, fall back to: settlement as
  several spends, and an admin parameterised by the order's seed UTxO.
- **Time.** 3.5 days, solo or small team. Order of priority: on-chain + tests
  → off-chain + devnet end to end → preprod deploy → frontend → pitch PDF.
  Dispute/arbiter is the first thing to trim if time runs short. Mutual close
  and the no-show refund stay.
- **Library maturity.** The smart wallet is marked "Draft, first version". We
  must pin v0.2.0.

## 9b. Open question: shortfall beyond the co-op's share

This only arises on orders with `advance_pct` above 0%. At 0% there is
nothing to claw back. On orders with an advance, the buyer sees their maximum
pre-finance at risk when they fund the order.

When the accepted quantity is far below what was collected, the advances
already paid can exceed what the accepted produce is worth to farmers plus
the co-op. Example:
- Terms: 1,000 units max, buyer price 10 ADA, farmer price 8 ADA, 60% advance.
- The buyer deposits 10,000 ADA.
- 1,000 units are collected, so 4,800 ADA of advances are paid out.
- The buyer accepts only 300 units, worth 3,000 ADA; the fee is 30 ADA.
- Farmers keep their 4,800 ADA advance, and the co-op's share floors at 0.
- The buyer is owed back 7,000 ADA for the 700 rejected units, but only
  5,170 ADA is left. **The 1,830 ADA gap must land on someone.**

No cap on advances removes this fully: if the buyer accepts nothing, any
advance paid is a loss. Some buyer risk is inherent in pre-finance. In the
real world, pre-finance is a debt the co-op owes the buyer.

Candidate answers (Duncan to investigate):
- **(a) The buyer's refund is reduced.** Simple, but buyers bear quality risk.
  **MVP default.**
- **(b) A lower advance %.** Shrinks the gap but doesn't close it; farmers get
  less up front.
- **(c) A co-op bond deposited at open, which absorbs losses first.** Fair,
  but it asks cash-poor co-ops for cash, which is the problem we're solving.
- **(d) Record the shortfall on-chain as a co-op debt**, visible in the co-op's
  history and settled from its next order. Builds a credit record, which
  feeds Option B.
- **(e) A guarantee fund paid from platform fees or Option B investors.**
  Covers the gap; that is roadmap.

Builder: keep the shortfall rule isolated in the settlement arithmetic, so
changing from (a) later is a local change.

### Later: one fee key per network

`platform_fee_pkh` is Farmgate's preprod key, written into the contract. A
mainnet deployment needs its own key, best set through Aiken's per-network
`[config]` in `aiken.toml` so the same source builds for each network.
