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

## Farmgate Escrow

- **Advance setting (`advance_pct`)**: the share of the farmer price paid at
  collection. 0% means paid after sale; 50% means half up front.
- **Settlement**: the final payout once the buyer and co-op board (or the
  arbiter) agree how many units were accepted.
- **Shortfall**: when advances already paid are worth more than the accepted
  produce. The buyer carries it in this version (design §9b, option (a)).
