# Glossary

Plain-language notes on the terms used while building Farmgate Escrow. Added to
as the build goes.

## Cardano basics

- **ADA / lovelace**: ADA is Cardano's currency. 1 ADA = 1,000,000 lovelace.
  On-chain code only uses lovelace, as whole numbers, so there are no decimals
  and no rounding surprises.
- **UTxO (unspent transaction output)**: a "box" of value sitting at an
  address. Cardano has no account balances: an address's balance is the sum of
  its boxes. A transaction opens (spends) some boxes and creates new ones.
- **Datum**: data attached to a box. Our order's running state (who delivered
  what, what's been advanced) lives in the datum of the order's box.
- **Validator (smart contract)**: a small program that says yes or no to a
  transaction. It can't move money by itself; it can only approve or reject
  the transactions people submit.
- **Aiken**: the language our validators are written in. It compiles to
  Plutus, the code Cardano runs.

## Aiken

- **Type**: a named shape for data, e.g. `Tally { collected, advanced }`.
- **Pure function**: a function whose answer depends only on its inputs, like
  `settle(...)`. Easy to test, because the same input always gives the same
  output.
- **`test`**: a function that must return `True` for the test to pass. Run
  them all with `aiken check`.
- **Integer division rounds down**: `7 / 2 == 3`. Every money calculation in
  this project rounds down, so we never promise more lovelace than exists.

## Transactions and smart wallets

- **eUTxO (extended UTxO)**: Cardano's model. A transaction lists the boxes it
  spends (inputs) and the boxes it creates (outputs). Validators see the whole
  transaction at once and check it before it happens. Nothing changes halfway.
- **Signature (`extra_signatories`)**: the list of keys that signed the
  transaction. "The farmer signed" means the farmer's key hash is in that list.
- **Validity range**: the time window in which a transaction is allowed to be
  added to the chain. Validators use it to check deadlines.
- **Smart wallet (ContractsLibrary)**: a box guarded by a reusable contract.
  It needs M-of-N board signatures to pay out, and it runs a list of extra
  "rule scripts" on every payout.
- **Withdraw-0 / delegated rule script**: a trick for attaching extra rules to
  a transaction. The rule script is run by "withdrawing 0 ADA" from its own
  account, which forces it to approve the transaction. `order_rules` is one.
- **NFT (wallet token)**: a one-of-a-kind token that marks *the* real order
  box, so a fake box at the same address can't be mistaken for it.
- **`fail` test**: a test that passes only if the code rejects the
  transaction. We use them to prove each attack is blocked.

## Farmgate Escrow

- **Tally**: one farmer's running scorecard on an order: units `collected`
  and lovelace `advanced` so far.
- **Admin script (`order_admin`)**: the order wallet's admin. The library
  normally lets a person be admin, and that person could empty the wallet.
  Our admin is a script that can only open, settle or refund an order.
- **Mint / burn**: creating (+1) or destroying (−1) a token. The order's NFT
  is minted when the order opens and burned when it closes, so "is the token
  being minted or burned?" tells the admin which kind of transaction it is.
- **Settings UTxO**: a separate box (from ContractsLibrary) holding the co-op
  board's member list and how many must sign (M-of-N).
- **Arbiter**: an agreed third party who can settle a dispute, together with
  either the buyer or the co-op board.
- **Mutation testing**: switching off one rule in the code to check that a
  test notices. If no test fails, that rule is unguarded.
- **Collection**: one farmer delivering produce. The farmer and collector
  co-sign, and the advance (if any) is paid straight from the escrow.

- **Advance setting (`advance_pct`)**: the share of the farmer price paid at
  collection. 0% means paid after sale; 50% means half up front.
- **Settlement**: the final payout once the buyer and co-op board (or the
  arbiter) agree how many units were accepted.
- **Shortfall**: when advances already paid are worth more than the accepted
  produce. The buyer carries it in this version (design §9b, option (a)).

## Stablecoin and order currency

A **stablecoin** is a Cardano token designed to keep a steady value, usually
one US dollar. To the chain it is just another native token, named by a
**policy id** (the script that controls minting it) and an **asset name**.

Each Farmgate order names its **currency**: ADA, or one such token. The
contracts count every amount in that currency, so a farmer advanced 480 tUSD
at collection is still owed dollars, not a number of ADA whose value may have
moved by settlement. Every output that carries a token must also hold a
little ADA (the **minimum UTxO**, about 1.2 ADA), so token payouts carry that
small amount of ADA too.
