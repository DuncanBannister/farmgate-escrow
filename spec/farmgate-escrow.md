# Farmgate Escrow

A buyer pre-finances a produce order. The co-op pays its farmers part of the
price on the day they deliver, out of the buyer's money held in escrow.
Everyone is paid the rest when the buyer confirms what arrived. Cardano
enforces every step: nobody can move the money except by the rules below.

This document describes the protocol as the contracts in
[`on-chain/`](../on-chain/) implement it. The reasoning behind the design,
and the options that were set aside, are in
[`docs/superpowers/specs/2026-12-10-farmgate-escrow-design.md`](../docs/superpowers/specs/2026-12-10-farmgate-escrow-design.md).

## Actors

| Actor | Role | Identified by |
|---|---|---|
| **Buyer** | Pre-finances the order and confirms how much produce was accepted | A payment key (`buyer`) and an address (`buyer_address`) |
| **Co-op board** | Approves opening, settling and cancelling an order, M of N | ContractsLibrary's settings token, which lists the members and the threshold |
| **Collector** | The co-op's person at the farm gate; co-signs every receipt | A payment key (`collector`) |
| **Farmer** | Delivers produce, co-signs their receipt, receives the advance and the balance | A payment key and an address, one entry per farmer (1 to 20) |
| **Arbiter** | Decides the accepted quantity if the buyer and the board disagree; can never act alone | A payment key (`arbiter`) |
| **Farmgate** | The platform; receives 1% of the accepted value at settlement | A fixed payment key built into the contract (`platform_fee_pkh`) |

## Assets

- **The order's currency.** ADA, or one token such as a stablecoin, named by
  its policy ID and asset name (`currency`). Every amount in the order is
  counted in this currency only.
- **The wallet token.** One token, minted when the order opens and burned
  when it closes. It marks the order's escrow and exists only while the order
  is live.
- **The settings token.** ContractsLibrary's token that holds the co-op
  board's members and threshold. Orders read it as a reference input; it never
  moves.
- **Test dollars (tUSD), on test networks only.** A worthless token with an
  open minting policy (`d441227553a0f1a965fee7d60a0f724b368dd1bddbc208730fccebcf`),
  used to try stablecoin-priced orders on preprod.

## Order terms

An order's terms are fixed when it opens. They are a parameter of its scripts,
so changing a single field would give a different script and a different
order.

| Field | Meaning |
|---|---|
| `seed` | An output the buyer spends to open the order, which makes every order unique |
| `product`, `unit` | Labels for people, such as "Honey" and "1 kg"; never interpreted |
| `currency` | ADA or a token, as above |
| `buyer`, `buyer_address` | The buyer's key and where their refund goes |
| `coop_address` | Where the co-op's margin goes |
| `collector`, `arbiter` | Keys, as above |
| `fee_address`, `fee_bps` | Farmgate's address and fee; must be Farmgate's key and exactly 100 basis points |
| `settings_policy`, `settings_token_name` | The co-op board's settings token |
| `buyer_price_per_unit`, `farmer_price_per_unit` | Prices in the currency's smallest unit |
| `max_units` | The most produce the order covers |
| `advance_pct` | The share of the farmer price paid at the gate, 0 to 100. 0 means farmers are paid only after the sale |
| `deadline` | When collections stop and an unused order can be refunded |
| `farmers` | Each farmer's key and address |

An order can open only if its terms are sound (`terms_valid`):

- the advance is between 0% and 100%, and `max_units` and the farmer price are
  positive;
- the fee goes to Farmgate's key at exactly 1%;
- the farmer price leaves room for the fee, so a fully funded escrow can always
  pay at settlement: `farmer_price × 10000 + buyer_price × fee_bps ≤ buyer_price × 10000`;
- there are 1 to 20 farmers, and every farmer, the buyer, the co-op and
  Farmgate have different addresses;
- each farmer's address is paid to that farmer's own key.

## State

The order's running state sits in its escrow's datum, in the entry the
`order_rules` script owns:

| Field | Meaning |
|---|---|
| `terms_hash` | A fingerprint of the terms, so the state can't be swapped with another order's |
| `tallies` | One per farmer, in the same order as `farmers`: units collected and amount advanced |
| `total_collected` | Units collected across all farmers |
| `receipts` | How many collections have been recorded |

## Scripts

Each order gets its own set of scripts, built from its terms. Most come from
[ContractsLibrary](https://github.com/input-output-hk/contracts-library).

| Script | From | What it does for the order |
|---|---|---|
| Smart wallet | ContractsLibrary | Holds the escrow. Every spend needs the board's M-of-N signatures plus every rule script below |
| Recipient allow-list | ContractsLibrary | Money leaving the escrow may only go to the order's farmers, the co-op, the buyer or Farmgate |
| Deposit allow-list | ContractsLibrary | Only the order's currency can be deposited. An ADA order accepts no tokens at all |
| Settings | ContractsLibrary | Holds the co-op board, read by the wallet and by `order_admin` |
| `order_rules` | Farmgate | Guards every collection at the farm gate |
| `order_admin` | Farmgate | The wallet's admin; allows only opening, settling and refunding |

The library's smart wallet lets its admin rewrite the wallet's rules and close
it, sending the funds anywhere. Farmgate makes the admin a script,
`order_admin`, instead of a person, so that power can only be used in the
three ways described below.

## Transactions

### Set up the board

The co-op mints ContractsLibrary's settings token, listing its board members
and how many must sign. One signature from whoever pays. Done once per co-op.

### Publish the order's scripts

The buyer publishes the order's scripts as reference scripts and registers the
stake credentials of `order_admin` and `order_rules`. This is ordinary
Cardano practice that keeps later transactions under the 16 KB size limit. The
ADA locked with the reference scripts stays in the buyer's wallet and can be
reclaimed.

`order_rules` may be registered only if the wallet starts with this order's
initial state. `order_admin` may always be registered and is never
deregistered.

### Open

Mints the wallet token and creates the escrow with the order's initial state.
`order_admin` (`Open`) requires:

- the terms are sound;
- the transaction is valid only until before the deadline;
- the **buyer** and **the board** both signed;
- the new wallet carries exactly this order's rules: the `order_rules` state at
  its starting point, the recipient allow-list and the deposit allow-list.

### Deposit

The buyer adds money to the escrow, in the order's currency only (deposit
allow-list). Collections need the escrow fully funded, so the buyer deposits
the full order value, `max_units × buyer_price_per_unit`.

### Collect at the farm gate

One farmer delivers produce. `order_rules` works out what happened from how
the state changes, so it needs no redeemer. It requires:

- the transaction has a validity range that ends by the deadline;
- exactly one farmer's tally grew, by some `units > 0`, and their advance grew
  by exactly `units × farmer_price × advance_pct / 100`;
- the order's total stays within `max_units`, and one receipt is added;
- the state's fingerprint is unchanged;
- **that farmer** and **the collector** both signed (and the wallet requires
  **the board**);
- the escrow loses exactly the advance, which goes to that farmer's address;
- for a token-priced order, the escrow's own ADA is not touched;
- the escrow still holds the full order value, less the advances already paid.

### Settle

Burns the wallet token and pays everyone. `order_admin` (`Settle {
accepted_units }`) requires:

- `0 ≤ accepted_units ≤ total_collected`;
- it is authorised by **the buyer and the board**, or by **the arbiter with
  either of them**;
- every farmer, Farmgate, the co-op and the buyer receive at least what the
  settlement formula gives them.

### Refund

Burns the wallet token and returns everything to the buyer. `order_admin`
(`Refund`) requires:

- nothing has been collected;
- either the deadline has passed (no signatures needed, so a buyer's money
  can never be stuck), or **the buyer and the board** cancel together;
- the buyer receives everything in the escrow.

## Settlement formula

All amounts are in the order's currency, and every division rounds down
(`settle` in [`settlement.ak`](../on-chain/lib/farmgate/settlement.ak)).

- **Each farmer's entitlement** is their share of the accepted quantity, in
  proportion to what they delivered:
  `accepted_units × collected × farmer_price / total_collected`.
- **Each farmer is paid** their entitlement minus their advance, never below
  zero. Advances are never clawed back.
- **Farmgate's fee** is `accepted_units × buyer_price × fee_bps / 10000`.
- **The co-op keeps** what is left of the accepted value after the fee and
  the farmers' costs, never below zero.
- **The buyer receives** everything else in the escrow. If the advances paid
  are worth more than the accepted produce, the buyer bears that shortfall.

### Example

The first order run on preprod, on 13 December 2026: honey, up to 100 kg, the
buyer paying 10 ADA a kilo and farmers getting 8 ADA a kilo, with a 50%
advance.

| Step | Escrow afterwards | Paid out |
|---|---|---|
| Deposit 1,000 ADA | 1,005 ADA (with the 5 ADA the wallet keeps) | |
| Duncan delivers 20 kg | 925 ADA | Duncan 80 ADA (20 × 8 × 50%) |
| Buyer accepts 20 kg | closed | Duncan 80 ADA, Farmgate 2 ADA, co-op 38 ADA, buyer 805 ADA |

The co-op's 38 ADA is the accepted value (200 ADA) less Farmgate's fee
(2 ADA) and the farmers' cost (160 ADA). The README links each transaction.

## Invariants

1. **Only the rules move the money.** The escrow can be spent only by a
   collection, a settlement or a refund as described above.
2. **Nobody can act alone.** Opening and settling need the buyer and the board,
   or the arbiter with one of them. A collection needs the farmer, the
   collector and the board. Only an unused order past its deadline can be
   refunded without signatures, and then only to the buyer.
3. **Money goes only to the order's parties**: its farmers, the co-op, the
   buyer and Farmgate.
4. **An advance is paid only for a delivery both sides signed for**, at the
   rate fixed in the terms, and only while the escrow holds the whole order
   value.
5. **Advances are never clawed back.** A farmer keeps what they were paid at
   the gate.
6. **Farmgate's fee is 1% of the accepted value, paid to Farmgate's key.**
   No co-op or buyer can open an order with any other fee, even by building
   the transaction themselves.
7. **An order's terms never change** once it is open.
8. **An order is counted in one currency**, and the escrow accepts no other.
9. **A buyer's money is never stuck.** An unused order can always be refunded
   after its deadline.

## Out of scope

- **Quality and grading.** The buyer and the board agree the accepted
  quantity off-chain; the contract records and enforces their decision.
- **Partial or repeated settlements.** An order settles once.
- **Investor pools.** Third parties funding orders for interest are on the
  roadmap, not in this protocol.
- **Mainnet.** Farmgate's fee key is set for preprod. Mainnet needs Farmgate's
  mainnet key and a security review.
