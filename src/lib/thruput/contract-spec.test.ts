import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { readFileSync } from "node:fs";
import {
  MockTransport,
  createThruputClient,
  toBase58,
} from "@thruputchain/client";
import { hashContract } from "@thruputchain/client/contract";
import { codec, ContractType, CxsWriter, serialize } from "@thruputchain/protocol";
import { loadContractSpec } from "./contract-spec";

const address = new Uint8Array(32).fill(7);

const rv32 = (path: string) => {
  const data = new Uint8Array(readFileSync(new URL(path, import.meta.url)));
  const contract = {
    contract_type: ContractType.kRv32,
    rv32_contract: { data },
  } as const;
  return { data, contract, hash: hashContract(contract) };
};

// Counter built by the released v7 writer (spec schema 3); tests consume its complete envelope.
const counter = rv32("../../../tests/fixtures/counter-v7.rv32a");

/** Serve an RV32 artifact as the contract deployed at `address`. */
function mockDeployment(
  t: TestContext,
  client: Awaited<ReturnType<typeof createThruputClient>>,
  { data, contract, hash }: ReturnType<typeof rv32>,
) {
  t.mock.method(client, "getContractDeployment", async () => ({
    address,
    stateBlockHeight: 42n,
    deployment: { hash, size: data.length, contractType: 3 },
  }));
  t.mock.method(client, "getContractArtifact", async () => ({
    hash,
    contractXdr: serialize(contract, codec.Contract),
  }));
}

test("current-spec previews preserve event identity and expose malformed matches", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  mockDeployment(t, client, counter);
  const signature = new Uint8Array(
    Buffer.from(
      "f0c8fa264c489d9d6bc8796daa7d6ab408d76b37ef41b6d6d951e20f63d10f52",
      "hex",
    ),
  );
  const topic = new Uint8Array(32);
  topic[31] = 42;
  const entry = {
    transactionHash: address,
    blockHeight: 40n,
    sequenceNumber: 0,
    event: { address, topics: [signature, topic], data: new Uint8Array() },
  };
  const result = await loadContractSpec(
    client,
    toBase58(address),
    Promise.resolve([
      entry,
      {
        ...entry,
        sequenceNumber: 1,
        event: { ...entry.event, topics: [signature] },
      },
      {
        ...entry,
        sequenceNumber: 2,
        event: { ...entry.event, topics: [new Uint8Array(32)] },
      },
    ]),
  );
  assert.equal(result.status, "available");
  if (result.status !== "available") assert.fail("Expected metadata");
  assert.equal(result.metadata, "spec");
  assert.equal(result.name, "Counter");
  assert.ok(
    result.methods.some(
      (method) =>
        method.name === "increment" &&
        method.parameters === "amount: u64" &&
        method.returns === "void" &&
        method.effect === "",
    ),
  );
  assert.deepEqual(
    result.errors.map((error) => ({
      name: error.name,
      members: error.members,
    })),
    [{ name: "CounterError", members: ["NotAuthorized = 1"] }],
  );
  assert.deepEqual(result.events, [
    { name: "PingEvent", fields: "tag: u64 [indexed]" },
  ]);
  assert.equal(result.eventPreviews.length, 2);
  for (const preview of result.eventPreviews) {
    assert.equal(preview.hash, toBase58(counter.hash));
    assert.equal(preview.stateBlockHeight, "42");
  }
  assert.equal(result.eventPreviews[0].status, "decoded");
  if (result.eventPreviews[0].status === "decoded")
    assert.equal(result.eventPreviews[0].values[0].value, "42");
  assert.equal(result.eventPreviews[1].status, "invalid");
});

test("an indexed string shows its hash instead of the original text", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  mockDeployment(t, client, rv32("../../../tests/fixtures/events.rv32a"));
  const signature = Buffer.from(
    "ba3dce2fe083d3e25865483c0668b7d28182a2f81516ed4092dd5209e5ed7d58",
    "hex",
  );
  const hash = "00ab".repeat(16);
  const data = new CxsWriter();
  data.writeVarOpaque(new Uint8Array(), 0);
  const result = await loadContractSpec(client, toBase58(address), Promise.resolve([{
    transactionHash: address,
    blockHeight: 40n,
    sequenceNumber: 0,
    event: {
      address,
      topics: [signature, Buffer.from(hash, "hex"), new Uint8Array(32)],
      data: data.finish(),
    },
  }]));
  if (result.status !== "available") assert.fail("Expected metadata");
  const preview = result.eventPreviews[0];
  if (preview?.status !== "decoded") assert.fail("Expected TaggedAction");
  assert.deepEqual(preview.values[0], {
    name: "category",
    type: "string · indexed hash (original value unavailable)",
    value: `"0x${hash}"`,
  });
});

test("contract spec loader preserves snapshot absence", async () => {
  const client = await createThruputClient({ transport: new MockTransport() });
  assert.deepEqual(await loadContractSpec(client, toBase58(address)), {
    status: "notDeployed",
    stateBlockHeight: "0",
  });
});

test("unavailable artifact does not become an absent deployment", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  t.mock.method(client, "getContractDeployment", async () => ({
    address,
    stateBlockHeight: 42n,
    deployment: { hash: address, size: 100, contractType: 3 },
  }));
  const result = await loadContractSpec(client, toBase58(address));
  assert.equal(result.status, "unavailable");
});

test("a SignedOp 0.2 wallet shows its generic types, Encoded body and AnyOf grant", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  // The PermitWallet that the local seed deploys (SDK 0.68.0-rc.3).
  mockDeployment(
    t,
    client,
    rv32("../../../scripts/seed-local-node/contracts/permit_wallet.rv32a"),
  );
  const result = await loadContractSpec(client, toBase58(address));
  if (result.status !== "available") assert.fail("Expected metadata");
  assert.equal(result.metadata, "spec");
  assert.deepEqual(result.interfaces, ["PermitWallet@0.4.0", "SignedOp@0.2.0"]);
  const signedOp = result.methods.find(
    (method) => method.name === "execute_signed_op",
  );
  assert.equal(
    signedOp?.parameters,
    "op: Operation<WalletRequest>, signature: [u8; 64]",
  );
  assert.equal(
    signedOp?.returns,
    "SignedToken<AnyOf<(DeleteAllowanceGrant, PermitGrant)>>",
  );
  const operation = result.types.find((type) => type.name === "Operation<T>");
  assert.deepEqual(operation?.members, [
    "block_expiry_height: i64",
    "nonce: u64",
    "body: Encoded<T>",
  ]);
  assert.ok(
    result.types.some((type) =>
      type.members.includes("grant: SignedToken<PermitGrant>"),
    ),
  );
});

test("a contract built before SDK 0.68 says so instead of failing", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  // Counter built with SDK 0.60.1: spec schema 1.
  mockDeployment(t, client, rv32("../../../tests/fixtures/counter-v6.rv32a"));
  const result = await loadContractSpec(client, toBase58(address));
  if (result.status !== "available") assert.fail("Expected metadata");
  assert.equal(result.metadata, "unsupportedSchema");
  assert.equal(
    result.schemaNotice,
    "This contract was built with an older SDK (spec schema 1). Rebuild it with SDK 0.68 or newer to show its spec.",
  );
  assert.deepEqual(result.methods, []);
});
