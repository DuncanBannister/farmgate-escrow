// End-to-end: a whole order on a local devnet, through ContractsLibrary's
// smart wallet and our two scripts. Runs when a devnet is up (INDEXER_URL, or
// the default Yaci address) and the blueprint is bundled; skips otherwise,
// unless CARDANO_INIT_REQUIRE_DEVNET is set, which makes a skip a failure.
import {
  MeshWallet,
  deserializeAddress,
  mint,
  output,
  pubKeyAddress,
  resolveNativeScriptHash,
  serializeAddressObj,
  stringToHex,
} from "@meshsdk/core";
import { settingsScriptAddress } from "@contracts-library/meshjs";
import { beforeAll, describe, expect, it } from "vitest";

import { bundledBlueprint } from "./blueprint.generated.js";
import { readOrder } from "./chain.js";
import {
  type Account,
  NETWORK_ID,
  amountAt,
  build,
  chainNowMs,
  devnetReachable,
  fundedAccount,
  lovelaceAt,
  makeProvider,
  signAllAndSubmit,
} from "./devnet-helpers.js";
import {
  type ScriptRefs,
  collectParts,
  deployOrderScriptsParts,
  registerAdminParts,
  scriptRefsOf,
  fundOrderParts,
  launchCoopParts,
  openOrderParts,
  refundParts,
  settleParts,
} from "./order.js";
import { orderScripts } from "./scripts.js";
import { advanceFor, settle } from "./settlement.js";
import { ADA, type Currency, type OrderTerms, PLATFORM_FEE_PKH, unitOf } from "./terms.js";

// Every order pays its 1% fee to Farmgate: the contract refuses any other address.
const feeAddress = serializeAddressObj(pubKeyAddress(PLATFORM_FEE_PKH), 0);

const reachable = (await devnetReachable()) && bundledBlueprint !== null;
if (!reachable && process.env.CARDANO_INIT_REQUIRE_DEVNET) {
  throw new Error("CARDANO_INIT_REQUIRE_DEVNET is set but no devnet or blueprint is available");
}

/** A key-only account: signs, holds no funds. */
async function signer(): Promise<Account> {
  const wallet = new MeshWallet({
    networkId: NETWORK_ID,
    key: { type: "mnemonic", words: MeshWallet.brew() as string[] },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const { pubKeyHash } = deserializeAddress(address);
  return {
    wallet,
    address,
    keyHash: pubKeyHash,
    enterpriseAddress: serializeAddressObj(pubKeyAddress(pubKeyHash), NETWORK_ID),
  };
}

describe.skipIf(!reachable)("order lifecycle (devnet)", () => {
  const provider = makeProvider();
  let buyer: Account, collector: Account, arbiter: Account;
  let board: Account[];
  let settingsUtxo: Awaited<ReturnType<typeof provider.fetchUTxOs>>[number];
  let settingsPolicy: string;

  beforeAll(async () => {
    [buyer, collector] = await Promise.all([fundedAccount(provider), fundedAccount(provider)]);
    arbiter = await signer();
    board = await Promise.all([signer(), signer(), signer()]);

    // The co-op's board: any 2 of 3 must sign.
    const seed = (await collector.wallet.getUtxos())[0]!;
    const launch = launchCoopParts({
      seed,
      board: board.map((b) => b.keyHash),
      threshold: 2,
      applyAuth: { kind: "key", hash: collector.keyHash },
      networkId: NETWORK_ID,
    });
    const hash = await signAllAndSubmit(provider, await build(provider, collector, launch.parts), [
      collector,
    ]);
    const address = settingsScriptAddress(launch.settings, NETWORK_ID);
    settingsUtxo = (await provider.fetchUTxOs(hash)).find((u) => u.output.address === address)!;
    settingsPolicy = launch.settingsPolicy;
  }, 240_000);

  async function newOrder(
    advancePct: number,
    farmers: Account[],
    currency: Currency = ADA,
  ): Promise<OrderTerms> {
    // Each order gets its own buyer: funding locks 10,000 ADA.
    return newOrderFor(await fundedAccount(provider), advancePct, farmers, currency);
  }

  async function newOrderFor(
    who: Account,
    advancePct: number,
    farmers: Account[],
    currency: Currency,
  ): Promise<OrderTerms> {
    buyer = who;
    const seed = (await provider.fetchAddressUTxOs(buyer.address))[0]!;
    return {
      seed: seed.input,
      product: "green coffee",
      unit: "60 kg bag",
      currency,
      buyer: buyer.keyHash,
      buyerAddress: buyer.enterpriseAddress,
      // The co-op pays collection fees from its own address, so the change
      // from a collection lands on the order's recipient list.
      coopAddress: collector.address,
      collector: collector.keyHash,
      arbiter: arbiter.keyHash,
      feeAddress,
      settingsPolicy,
      settingsTokenName: "73657474696e6773",
      buyerPricePerUnit: 10_000_000n,
      farmerPricePerUnit: 8_000_000n,
      maxUnits: 1000n,
      advancePct,
      feeBps: 100,
      deadline: (await chainNowMs()) + 2 * 3_600_000,
      farmers: farmers.map((f) => ({ pkh: f.keyHash, address: f.enterpriseAddress })),
    };
  }

  const boardSigners = () => [board[0]!, board[1]!];

  const refsByOrder = new Map<string, ScriptRefs>();
  const refsFor = (t: OrderTerms) => refsByOrder.get(t.seed.txHash + t.seed.outputIndex)!;

  async function openAndFund(t: OrderTerms) {
    const scripts = orderScripts(t, NETWORK_ID);
    const seed = (await provider.fetchAddressUTxOs(buyer.address)).find(
      (u) => u.input.txHash === t.seed.txHash && u.input.outputIndex === t.seed.outputIndex,
    )!;
    let refs: ScriptRefs = {};
    const [first, second] = deployOrderScriptsParts(scripts, buyer.address);
    for (const batch of [first!, second!]) {
      const parts = batch === second ? [...batch, ...registerAdminParts(scripts, refs)] : batch;
      const tx = await build(provider, buyer, parts, [seed]);
      const hash = await signAllAndSubmit(provider, tx, [buyer]);
      refs = { ...refs, ...scriptRefsOf(await provider.fetchUTxOs(hash)) };
    }
    refsByOrder.set(t.seed.txHash + t.seed.outputIndex, refs);
    const seedUtxo = (await provider.fetchAddressUTxOs(buyer.address)).find(
      (u) => u.input.txHash === t.seed.txHash && u.input.outputIndex === t.seed.outputIndex,
    )!;
    const open = openOrderParts({
      terms: t,
      seedUtxo,
      settingsUtxo,
      boardSigners: boardSigners().map((b) => b.keyHash),
      validUntil: (await chainNowMs()) + 120_000,
      refs,
      networkId: NETWORK_ID,
    });
    await signAllAndSubmit(provider, await build(provider, buyer, open), [buyer, ...boardSigners()]);
    const opened = (await readOrder(provider, scripts))!;
    const fund = fundOrderParts({
      terms: t,
      walletUtxo: opened.utxo,
      state: opened.state,
      amount: t.maxUnits * t.buyerPricePerUnit,
      networkId: NETWORK_ID,
    });
    await signAllAndSubmit(provider, await build(provider, buyer, fund), [buyer]);
    return scripts;
  }

  async function collect(t: OrderTerms, farmers: Account[], farmerIx: number, units: bigint) {
    const scripts = orderScripts(t, NETWORK_ID);
    const order = (await readOrder(provider, scripts))!;
    const now = await chainNowMs();
    const parts = collectParts({
      terms: t,
      walletUtxo: order.utxo,
      state: order.state,
      settingsUtxo,
      farmerIx,
      units,
      boardSigners: boardSigners().map((b) => b.keyHash),
      validFrom: now - 60_000,
      validUntil: now + 120_000,
      refs: refsFor(t),
      networkId: NETWORK_ID,
    });
    return signAllAndSubmit(provider, await build(provider, collector, parts), [
      collector,
      farmers[farmerIx]!,
      ...boardSigners(),
    ]);
  }

  it("happy path at 50%: advances at collection, the rest at settlement", async () => {
    const farmers = await Promise.all([signer(), signer()]);
    const t = await newOrder(50, farmers);
    const scripts = await openAndFund(t);

    await collect(t, farmers, 0, 600n);
    await collect(t, farmers, 1, 400n);
    expect(await lovelaceAt(provider, farmers[0]!.enterpriseAddress)).toBe(advanceFor(t, 600n));
    expect(await lovelaceAt(provider, farmers[1]!.enterpriseAddress)).toBe(advanceFor(t, 400n));

    const order = (await readOrder(provider, scripts))!;
    expect(order.state.totalCollected).toBe(1000n);
    const coopBefore = await lovelaceAt(provider, collector.address);
    const expected = settle(t, order.state, 1000n, order.lovelace);
    const feeBefore = await lovelaceAt(provider, feeAddress);
    const parts = settleParts({
      terms: t,
      walletUtxo: order.utxo,
      state: order.state,
      acceptedUnits: 1000n,
      signers: [buyer.keyHash, ...boardSigners().map((b) => b.keyHash)],
      settingsUtxo,
      refs: refsFor(t),
      networkId: NETWORK_ID,
    });
    await signAllAndSubmit(provider, await build(provider, buyer, parts), [buyer, ...boardSigners()]);

    expect(await readOrder(provider, scripts)).toBeUndefined();
    expect(await lovelaceAt(provider, farmers[0]!.enterpriseAddress)).toBe(
      advanceFor(t, 600n) + expected.farmerPayouts[0]!,
    );
    expect(await lovelaceAt(provider, farmers[1]!.enterpriseAddress)).toBe(
      advanceFor(t, 400n) + expected.farmerPayouts[1]!,
    );
    expect((await lovelaceAt(provider, feeAddress)) - feeBefore).toBe(expected.fee);
    expect((await lovelaceAt(provider, collector.address)) - coopBefore).toBe(expected.coop);
  }, 600_000);

  it("pay after sale (0%): nothing reaches farmers before settlement", async () => {
    const farmers = await Promise.all([signer(), signer()]);
    const t = await newOrder(0, farmers);
    const scripts = await openAndFund(t);
    await collect(t, farmers, 0, 700n);
    await collect(t, farmers, 1, 300n);
    expect(await lovelaceAt(provider, farmers[0]!.enterpriseAddress)).toBe(0n);

    const order = (await readOrder(provider, scripts))!;
    expect(order.state.receipts).toBe(2n);
    const expected = settle(t, order.state, 1000n, order.lovelace);
    const parts = settleParts({
      terms: t,
      walletUtxo: order.utxo,
      state: order.state,
      acceptedUnits: 1000n,
      signers: [buyer.keyHash, ...boardSigners().map((b) => b.keyHash)],
      settingsUtxo,
      refs: refsFor(t),
      networkId: NETWORK_ID,
    });
    await signAllAndSubmit(provider, await build(provider, buyer, parts), [buyer, ...boardSigners()]);
    expect(await lovelaceAt(provider, farmers[0]!.enterpriseAddress)).toBe(expected.farmerPayouts[0]!);
    expect(expected.farmerPayouts[0]).toBe(5_600_000_000n);
  }, 600_000);

  it("dispute: the arbiter and the board settle half", async () => {
    const farmers = await Promise.all([signer()]);
    const t = await newOrder(30, farmers);
    const scripts = await openAndFund(t);
    await collect(t, farmers, 0, 1000n);
    const order = (await readOrder(provider, scripts))!;
    const parts = settleParts({
      terms: t,
      walletUtxo: order.utxo,
      state: order.state,
      acceptedUnits: 500n,
      signers: [arbiter.keyHash, ...boardSigners().map((b) => b.keyHash)],
      settingsUtxo,
      refs: refsFor(t),
      networkId: NETWORK_ID,
    });
    await signAllAndSubmit(provider, await build(provider, buyer, parts), [
      buyer,
      arbiter,
      ...boardSigners(),
    ]);
    expect(await readOrder(provider, scripts)).toBeUndefined();
  }, 600_000);

  it("refund: buyer and board cancel before any collection", async () => {
    const t = await newOrder(50, [await signer()]);
    const scripts = await openAndFund(t);
    const order = (await readOrder(provider, scripts))!;
    const parts = refundParts({
      terms: t,
      walletUtxo: order.utxo,
      signers: [buyer.keyHash, ...boardSigners().map((b) => b.keyHash)],
      settingsUtxo,
      refs: refsFor(t),
      networkId: NETWORK_ID,
    });
    await signAllAndSubmit(provider, await build(provider, buyer, parts), [buyer, ...boardSigners()]);
    expect(await readOrder(provider, scripts)).toBeUndefined();
  }, 600_000);

  it("rejects a collection the farmer did not sign", async () => {
    const farmers = await Promise.all([signer()]);
    const t = await newOrder(50, farmers);
    const scripts = await openAndFund(t);
    const order = (await readOrder(provider, scripts))!;
    const now = await chainNowMs();
    const parts = collectParts({
      terms: t,
      walletUtxo: order.utxo,
      state: order.state,
      settingsUtxo,
      farmerIx: 0,
      units: 100n,
      boardSigners: boardSigners().map((b) => b.keyHash),
      validFrom: now - 60_000,
      validUntil: now + 120_000,
      refs: refsFor(t),
      networkId: NETWORK_ID,
    });
    // Drop the farmer from the required signers: the collector and board
    // alone try to record a delivery. order_rules must refuse it.
    const farmerKey = farmers[0]!.keyHash;
    const withoutFarmer = (parts as unknown[]).flat(3).filter(
      (p) => !(JSON.stringify(p, (_k, v) => (typeof v === "bigint" ? v.toString() : v)).includes(farmerKey) &&
        (p as { kind?: string }).kind === "guard"),
    );
    await expect(build(provider, collector, withoutFarmer as never)).rejects.toThrow(/evaluation failed/);
  }, 600_000);

  it("fits the chain's limits with the most farmers an order allows (20)", async () => {
    const farmers = await Promise.all(Array.from({ length: 20 }, () => signer()));
    const t = await newOrder(30, farmers);
    const scripts = await openAndFund(t);
    await collect(t, farmers, 0, 500n);
    await collect(t, farmers, 19, 500n);
    const order = (await readOrder(provider, scripts))!;
    const parts = settleParts({
      terms: t,
      walletUtxo: order.utxo,
      state: order.state,
      acceptedUnits: 1000n,
      signers: [buyer.keyHash, ...boardSigners().map((b) => b.keyHash)],
      settingsUtxo,
      refs: refsFor(t),
      networkId: NETWORK_ID,
    });
    await signAllAndSubmit(provider, await build(provider, buyer, parts), [buyer, ...boardSigners()]);
    expect(await readOrder(provider, scripts)).toBeUndefined();
  }, 600_000);

  it("priced in a stablecoin: advances and payouts in the token", async () => {
    // A test dollar token the buyer mints for themselves: a stand-in for a
    // real stablecoin, which the contracts treat the same way.
    buyer = await fundedAccount(provider);
    const policyScript = { type: "sig" as const, keyHash: buyer.keyHash };
    const usd: Currency = { policy: resolveNativeScriptHash(policyScript), name: stringToHex("tUSD") };
    const unit = unitOf(usd);
    const supply = 20_000_000_000n;
    await signAllAndSubmit(
      provider,
      await build(provider, buyer, [
        mint.native({ script: policyScript, assets: { [usd.name]: supply } }),
        output({ address: buyer.address, value: { [unit]: supply } }),
      ]),
      [buyer],
    );

    const farmers = await Promise.all([signer(), signer()]);
    const t = await newOrderFor(buyer, 50, farmers, usd);
    const scripts = await openAndFund(t);
    const funded = (await readOrder(provider, scripts, usd))!;
    expect(funded.amount).toBe(t.maxUnits * t.buyerPricePerUnit);

    await collect(t, farmers, 0, 600n);
    await collect(t, farmers, 1, 400n);
    expect(await amountAt(provider, farmers[0]!.enterpriseAddress, unit)).toBe(advanceFor(t, 600n));

    const order = (await readOrder(provider, scripts, usd))!;
    const expected = settle(t, order.state, 1000n, order.amount);
    const feeUsdBefore = await amountAt(provider, feeAddress, unit);
    const parts = settleParts({
      terms: t,
      walletUtxo: order.utxo,
      state: order.state,
      acceptedUnits: 1000n,
      signers: [buyer.keyHash, ...boardSigners().map((b) => b.keyHash)],
      settingsUtxo,
      refs: refsFor(t),
      networkId: NETWORK_ID,
    });
    await signAllAndSubmit(provider, await build(provider, buyer, parts), [buyer, ...boardSigners()]);

    expect(await readOrder(provider, scripts, usd)).toBeUndefined();
    expect(await amountAt(provider, farmers[0]!.enterpriseAddress, unit)).toBe(
      advanceFor(t, 600n) + expected.farmerPayouts[0]!,
    );
    expect(await amountAt(provider, farmers[1]!.enterpriseAddress, unit)).toBe(
      advanceFor(t, 400n) + expected.farmerPayouts[1]!,
    );
    expect((await amountAt(provider, feeAddress, unit)) - feeUsdBefore).toBe(expected.fee);
  }, 600_000);
});
