import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AddressFormatProvider } from "@/components/address-format-provider";
import { TransactionInputCard } from "./transaction-input-card";
import type { CallPreview } from "@/lib/thruput/transaction-input";

const render = (card: Awaited<ReturnType<typeof TransactionInputCard>>) =>
  renderToStaticMarkup(createElement(AddressFormatProvider, { initialFormat: "base58" }, card));

test("deployment with an initializer retains hash and funding with one wallet label", async () => {
  const call: CallPreview = {
    target: "wallet-address", selector: "0x01", calldata: "0x", gasLimit: "100",
    metadata: "Current spec", displayMethod: "Counter.initialize",
    arguments: [{ name: "count", type: "u64", value: "42" }],
  };
  const markup = render(await TransactionInputCard({ data: {
    hash: "transaction", rpcUrl: "http://localhost", status: { status: "committed", height: "4" }, receipt: null,
    loadInput: async () => ({
      status: "available", blockHeight: "4", transactionXdr: "0x", omitted: 0, mints: [],
      root: { ...call, displayMethod: "DefaultWallet.deploy", deployment: {
        hash: "deployed-contract-hash", funding: "12 native tokens", initializer: "Counter.initialize",
      } },
      requested: [call],
    }),
  } }));
  assert.match(markup, /deployed-contract-hash/);
  assert.match(markup, /12 native tokens/);
  assert.match(markup, /aria-label="Requested call"/);
  assert.match(markup, /count/);
  assert.match(markup, />42</);
  assert.equal((markup.match(/>Wallet</g) ?? []).length, 1);
  assert.match(markup, />Contract deployment</);
  assert.doesNotMatch(markup, />Call 1</);
});

test("wallet grants list minted token trees and the tokens each call receives", async () => {
  const call: CallPreview = {
    target: "counter-address", selector: "0x01", calldata: "0x", gasLimit: "100",
    metadata: "Current spec", displayMethod: "Counter.get", tokens: ["Mint 1"],
  };
  const markup = render(await TransactionInputCard({ data: {
    hash: "transaction", rpcUrl: "http://localhost", status: { status: "committed", height: "4" }, receipt: null,
    loadInput: async () => ({
      status: "available", blockHeight: "4", transactionXdr: "0x", omitted: 0,
      root: { ...call, target: "wallet-address", displayMethod: "DefaultWallet.execute", tokens: undefined },
      mints: [
        { status: "decoded", nodes: [
          { depth: 0, consumer: "consumer-root", payload: "0xaa" },
          { depth: 1, consumer: "consumer-child", payload: "0xbb" },
        ] },
        { status: "unreadable", bytes: "0x010203" },
      ],
      requested: [call],
    }),
  } }));
  assert.match(markup, /aria-label="Minted auth tokens"/);
  assert.match(markup, /href="\/address\/consumer-child"/);
  assert.match(markup, /margin-left:1rem/);
  assert.match(markup, /Payload 0xbb/);
  assert.match(markup, /0x010203/);
  assert.match(markup, />Call 1</);
  assert.match(markup, /<li>Mint 1<\/li>/);
  assert.match(markup, /Child grant at depth 1/);
});

test("a wallet request that only mints shows the grants and the root invocation", async () => {
  const markup = render(await TransactionInputCard({ data: {
    hash: "transaction", rpcUrl: "http://localhost", status: { status: "committed", height: "4" }, receipt: null,
    loadInput: async () => ({
      status: "available", blockHeight: "4", transactionXdr: "0x", omitted: 0,
      root: {
        target: "wallet-address", selector: "0x01", calldata: "0x", gasLimit: "100",
        metadata: "Built-in native ABI preview", displayMethod: "DefaultWallet.execute",
      },
      mints: [{ status: "decoded", nodes: [{ depth: 0, consumer: "consumer-root", payload: "0x" }] }],
      requested: [],
    }),
  } }));
  assert.match(markup, /aria-label="Minted auth tokens"/);
  assert.match(markup, /aria-label="Root invocation"/);
  assert.match(markup, />DefaultWallet.execute</);
  assert.doesNotMatch(markup, />Call 1</);
});
