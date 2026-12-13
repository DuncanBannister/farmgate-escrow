// Farmgate test dollars (tUSD): a worthless token for trying stablecoin-priced
// orders on a test network. Its minting policy is deliberately open, so anyone
// can mint it; that is what makes it a test token, never a real stablecoin.
import { type NativeScript, mint, output, stringToHex } from "@meshsdk/core";
import { type Currency, unitOf } from "farmgate-escrow-off-chain";

/** A native script with no conditions: every transaction may mint. */
export const TEST_DOLLAR_SCRIPT: NativeScript = { type: "all", scripts: [] };

export const TEST_DOLLAR: Currency = {
  policy: "d441227553a0f1a965fee7d60a0f724b368dd1bddbc208730fccebcf",
  name: stringToHex("tUSD"),
};

/** How many base units one click hands out: 10,000 tUSD. */
export const TEST_DOLLAR_GRANT = 10_000_000_000n;

/** The parts of a transaction minting a grant of tUSD to `address`. */
export const testDollarParts = (address: string) => [
  mint.native({ script: TEST_DOLLAR_SCRIPT, assets: { [TEST_DOLLAR.name]: TEST_DOLLAR_GRANT } }),
  output({ address, value: { [unitOf(TEST_DOLLAR)]: TEST_DOLLAR_GRANT } }),
];
