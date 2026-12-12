//// Farmgate Escrow: small transaction helpers shared by the validators.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{Assets}
use cardano/transaction.{Transaction}
use farmgate/types.{Currency}

/// The wallet must always keep at least this much ADA (the smart wallet
/// library's minimum for the wallet UTxO).
pub const min_wallet_lovelace = 1_500_000

/// Whether `pkh` signed the transaction.
pub fn signed_by(self: Transaction, pkh: VerificationKeyHash) -> Bool {
  list.has(self.extra_signatories, pkh)
}

/// How much of `currency` a value holds (lovelace when the currency is ADA).
pub fn amount_of(value: Assets, currency: Currency) -> Int {
  assets.quantity_of(value, currency.policy, currency.name)
}

/// Whether the transaction sends at least `amount` of `currency` to exactly
/// `address`, summed over all its outputs to that address.
pub fn paid_at_least(
  self: Transaction,
  address: Address,
  currency: Currency,
  amount: Int,
) -> Bool {
  let total = list.foldl(
    self.outputs,
    0,
    fn(output, acc) {
      if output.address == address {
        acc + amount_of(output.value, currency)
      } else {
        acc
      }
    },
  )
  total >= amount
}
