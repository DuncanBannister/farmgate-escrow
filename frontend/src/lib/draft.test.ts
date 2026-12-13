import { describe, expect, it } from "vitest";
import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { ADA, PLATFORM_FEE_PKH } from "farmgate-escrow-off-chain";

import { type DraftForm, FEE_BPS, feeProblem, opensProposal, proposalFrom, termsFrom } from "./draft";
import { decode, encode } from "./links";
import type { SavedCoop } from "./store";

const addr =
  "addr_test1qzhg7cyklvnqxmq6l6kcrfru904mp5xmpj6eegmudq2m2gdp8lxtfkc6pp2w3pwf043uxgtl3gdhsr6jpr9un4a0sq0szjmcn3";
const NOW = Date.UTC(2026, 11, 11, 12);
const platform = serializeAddressObj(pubKeyAddress(PLATFORM_FEE_PKH), 0);

const coop: SavedCoop = {
  name: "Kiambu Growers",
  settingsPolicy: "5e".repeat(28),
  settingsTokenName: "73657474696e6773",
  board: [
    { label: "Wanjiru", keyHash: "b1".repeat(28) },
    { label: "Otieno", keyHash: "b2".repeat(28) },
  ],
  threshold: 1,
};

const form = (over: Partial<DraftForm> = {}): DraftForm => ({
  product: "Green coffee",
  unit: "60 kg bag",
  currency: "ada",
  tokenPolicy: "",
  tokenName: "",
  buyerPrice: "10",
  farmerPrice: "8",
  maxUnits: "100",
  advancePct: 50,
  deadline: "2026-12-18T12:00",
  farmers: [{ name: "Ana", address: addr }],
  collector: addr,
  arbiter: addr,
  coopAddress: addr,
  ...over,
});

describe("proposalFrom", () => {
  it("builds a proposal whose approvers are the board's first members", () => {
    const p = proposalFrom(form(), coop, NOW, platform);
    expect(p.currency).toEqual(ADA);
    expect(p.buyerPricePerUnit).toBe(10_000_000n);
    expect(p.approvers).toEqual([{ name: "Wanjiru", keyHash: "b1".repeat(28) }]);
    expect(p.farmers[0]!.name).toBe("Ana");
    expect(decode(encode(p))).toEqual(p);
  });
  it("says what to fix", () => {
    expect(() => proposalFrom(form({ farmerPrice: "9.95" }), coop, NOW, platform)).toThrow(/must fit inside/);
    expect(() => proposalFrom(form({ buyerPrice: "ten" }), coop, NOW, platform)).toThrow(/should be a number/);
    expect(() => proposalFrom(form({ farmers: [{ name: "Ben", address: "nope" }] }), coop, NOW, platform)).toThrow(
      /Ben's address is not a Cardano address/,
    );
    expect(() => proposalFrom(form({ deadline: "2026-12-10T12:00" }), coop, NOW, platform)).toThrow(/at least an hour/);
    expect(() => proposalFrom(form({ currency: "token", tokenPolicy: "xyz" }), coop, NOW, platform)).toThrow(/policy id/);
  });
  it("names unnamed farmers by number", () => {
    expect(proposalFrom(form({ farmers: [{ name: " ", address: addr }] }), coop, NOW, platform).farmers[0]!.name).toBe(
      "Farmer 1",
    );
  });
});

describe("termsFrom", () => {
  it("makes the buyer's terms, which match the proposal they came from", () => {
    const p = proposalFrom(form(), coop, NOW, platform);
    const t = termsFrom(p, { keyHash: "c0".repeat(28), address: addr }, { txHash: "00".repeat(32), outputIndex: 1 });
    expect(t.buyer).toBe("c0".repeat(28));
    expect(t.farmers).toEqual([{ pkh: p.farmers[0]!.keyHash, address: addr }]);
    expect(opensProposal(t, p)).toBe(true);
    expect(opensProposal({ ...t, product: "Tea" }, p)).toBe(false);
  });
});

describe("the platform fee", () => {
  it("always goes to Farmgate's address, whatever the co-op drafts", () => {
    const p = proposalFrom({ ...form(), feeAddress: addr } as DraftForm, coop, NOW, platform);
    expect(p.feeAddress).toBe(platform);
    expect(p.feeBps).toBe(FEE_BPS);
  });
  it("refuses a fee address the contract would reject", () => {
    expect(() => proposalFrom(form(), coop, NOW, addr)).toThrow(/FEE_ADDRESS.*isn't Farmgate's/);
  });
  it("can't be drafted until Farmgate's fee address is set", () => {
    expect(() => proposalFrom(form(), coop, NOW, "")).toThrow(/FEE_ADDRESS/);
  });
  it("is checked again when the buyer opens the proposal", () => {
    const p = proposalFrom(form(), coop, NOW, platform);
    expect(feeProblem(p, platform)).toBeUndefined();
    expect(feeProblem({ ...p, feeAddress: addr }, platform)).toMatch(/fee would not go to Farmgate/);
    expect(feeProblem({ ...p, feeBps: 0 }, platform)).toMatch(/1%/);
  });
});
