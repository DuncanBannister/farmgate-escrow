//// Farmgate Escrow: on-chain types shared by `order_rules` and `order_admin`.
////
//// An order's terms are fixed when it opens and become script parameters,
//// so they can never change. The order's running state (who delivered what,
//// what has been advanced) lives in the order wallet's datum, in the
//// `spenders` entry owned by `order_rules`.

use aiken/cbor
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, blake2b_256}
use cardano/address.{Address, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// Most farmers one order can pay; keeps the datum and transactions small.
pub const max_farmers = 20

/// A farmer registered on an order: the key that co-signs their collection
/// receipts and the address their money goes to.
pub type Farmer {
  pkh: VerificationKeyHash,
  address: Address,
}

/// The immutable terms of one order. Prices are in the order's currency's
/// smallest unit (lovelace for ADA) per unit of produce;
/// `deadline` is POSIX time in milliseconds. `product` and `unit` are labels
/// for people (e.g. "green coffee", "60 kg bag") and are never interpreted.
/// The currency an order is priced and paid in: ADA (empty policy and name)
/// or a token such as a stablecoin.
pub type Currency {
  policy: PolicyId,
  name: AssetName,
}

/// ADA as an order currency.
pub const ada = Currency { policy: #"", name: #"" }

pub type OrderTerms {
  seed: OutputReference,
  product: ByteArray,
  unit: ByteArray,
  currency: Currency,
  buyer: VerificationKeyHash,
  buyer_address: Address,
  coop_address: Address,
  collector: VerificationKeyHash,
  arbiter: VerificationKeyHash,
  fee_address: Address,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  buyer_price_per_unit: Int,
  farmer_price_per_unit: Int,
  max_units: Int,
  advance_pct: Int,
  fee_bps: Int,
  deadline: Int,
  farmers: List<Farmer>,
}

/// One farmer's running totals: units collected and lovelace advanced.
pub type Tally {
  collected: Int,
  advanced: Int,
}

/// The order's running state, kept in the wallet datum. `tallies` lines up
/// with `OrderTerms.farmers`, one entry per farmer.
pub type OrderState {
  terms_hash: ByteArray,
  tallies: List<Tally>,
  total_collected: Int,
  receipts: Int,
}

/// What the admin script is asked to authorise.
pub type AdminAction {
  Open
  Settle { accepted_units: Int }
  Refund
}

/// Fingerprint of an order's terms, stored in its state so the state can be
/// matched to the right order.
pub fn terms_hash(terms: OrderTerms) -> ByteArray {
  blake2b_256(cbor.serialise(terms))
}

/// The state an order starts with: nothing collected yet.
pub fn initial_state(terms: OrderTerms) -> OrderState {
  OrderState {
    terms_hash: terms_hash(terms),
    tallies: list.map(
      terms.farmers,
      fn(_) { Tally { collected: 0, advanced: 0 } },
    ),
    total_collected: 0,
    receipts: 0,
  }
}

/// Farmgate's own payment key on preprod: every order's platform fee is paid
/// to an address with this key, at exactly `platform_fee_bps`.
pub const platform_fee_pkh: ByteArray =
  #"418e210838367f8aeeae293ece2eb58b477b8b2d6cc55e363fe0281c"

/// Farmgate's fee: 1% of the accepted value, in basis points.
pub const platform_fee_bps: Int = 100

/// Whether an order's terms are acceptable at opening:
/// - advance between 0% and 100%, a positive quantity;
/// - the platform fee goes to Farmgate (`platform_fee_pkh`) at exactly
///   `platform_fee_bps`, so no co-op or buyer can open an order without it;
/// - the farmer price leaves room for the fee, so a fully funded escrow can
///   always pay settlement (`fp*10000 + bp*fee_bps <= bp*10000`);
/// - 1 to `max_farmers` farmers, with addresses distinct from each other and
///   from the buyer, co-op and fee addresses.
pub fn terms_valid(terms: OrderTerms) -> Bool {
  let bp = terms.buyer_price_per_unit
  let fp = terms.farmer_price_per_unit
  let n = list.length(terms.farmers)
  let farmer_addresses = list.map(terms.farmers, fn(f) { f.address })
  let all_addresses = list.concat(
    farmer_addresses,
    [terms.buyer_address, terms.coop_address, terms.fee_address],
  )
  and {
    terms.advance_pct >= 0,
    terms.advance_pct <= 100,
    terms.fee_bps == platform_fee_bps,
    terms.fee_address.payment_credential == VerificationKey(platform_fee_pkh),
    terms.max_units > 0,
    fp > 0,
    fp * 10000 + bp * terms.fee_bps <= bp * 10000,
    n >= 1,
    n <= max_farmers,
    list.length(list.unique(all_addresses)) == n + 3,
    list.all(
      terms.farmers,
      fn(f) { f.address.payment_credential == VerificationKey(f.pkh) },
    ),
  }
}
