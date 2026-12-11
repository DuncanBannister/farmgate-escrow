//// Farmgate Escrow: small transaction helpers shared by the validators.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets
use cardano/transaction.{Transaction}

/// The wallet must always keep at least this much ADA (the smart wallet
/// library's minimum for the wallet UTxO).
pub const min_wallet_lovelace = 1_500_000

/// Whether `pkh` signed the transaction.
pub fn signed_by(self: Transaction, pkh: VerificationKeyHash) -> Bool {
  list.has(self.extra_signatories, pkh)
}

/// Whether the transaction sends at least `lovelace` to exactly `address`,
/// summed over all its outputs to that address.
pub fn paid_at_least(self: Transaction, address: Address, lovelace: Int) -> Bool {
  let total = list.foldl(
    self.outputs,
    0,
    fn(output, acc) {
      if output.address == address {
        acc + assets.lovelace_of(output.value)
      } else {
        acc
      }
    },
  )
  total >= lovelace
}
