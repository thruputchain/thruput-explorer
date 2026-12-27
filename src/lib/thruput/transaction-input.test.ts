import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import {
  MockTransport,
  createThruputClient,
  toBase58,
  hashContract,
  deriveEntrypointID,
  ThruputError,
} from "@thruputchain/client";
import { fixedBytes, signedToken } from "@thruputchain/client/contract";
import { DefaultWallet, ERC20, Token, TokenMint, TokenPermit, InterfaceDiscovery } from "@thruputchain/client/contracts";
import {
  codec,
  deserialize,
  serialize,
  gasAmount,
  calldata,
  ContractType,
  HogexecPrecompiledNativeContracts,
  authTokenPayload,
  contractAddress,
  type AuthTokenNode,
  type ContractAddress,
  type Invocation,
} from "@thruputchain/protocol";
import fixture from "../../../tests/fixtures/counter-deploy-input.json";
import { loadTransactionInput } from "./transaction-input";

const transaction = () =>
  deserialize(
    new Uint8Array(Buffer.from(fixture.inputXdr.slice(2), "hex")),
    codec.Transaction,
  );
const artifact = new Uint8Array(
  readFileSync(
    new URL("../../../tests/fixtures/counter-v7.rv32a", import.meta.url),
  ),
);
const contract = {
  contract_type: ContractType.kRv32,
  rv32_contract: { data: artifact },
} as const;
const contractHash = hashContract(contract);
const walletContract = {
  contract_type: ContractType.kNative,
  native_contract_id:
    HogexecPrecompiledNativeContracts.kNativeContractDefaultWallet,
} as const;
const walletHash = hashContract(walletContract);

test("retained input uses the selected native wallet without claiming historical identity", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  const bytes = new Uint8Array(Buffer.from(fixture.inputXdr.slice(2), "hex"));
  const hash = new Uint8Array(createHash("sha256").update(bytes).digest());
  t.mock.method(client, "getTransactionInput", async () => ({
    status: "available",
    transactionHash: hash,
    blockHeight: 4n,
    transactionXdr: bytes,
  }));
  t.mock.method(
    client,
    "getEffectiveContract",
    async ({
      address,
      context,
    }: {
      address: Uint8Array;
      context: "root" | "nested";
    }) => ({
      address,
      context,
      stateBlockHeight: 5n,
      selection: {
        source: "networkDefault",
        contract: {
          hash: walletHash,
          size: 0,
          contractType: ContractType.kNative,
        },
      },
    }),
  );
  t.mock.method(client, "getContractArtifact", async () => ({
    hash: walletHash,
    contractXdr: serialize(walletContract, codec.Contract),
  }));
  const result = await loadTransactionInput(client, toBase58(hash));
  assert.equal(result.status, "available");
  if (result.status !== "available") assert.fail();
  assert.match(result.root.method!, /DefaultWallet@0.1.0.deploy/);
  assert.match(result.root.metadata, /historical behavior/);
  assert.equal(result.root.source, "native");
  assert.equal(result.root.displayMethod, "DefaultWallet.deploy");
  assert.ok(result.root.deployment?.funding.endsWith(" native tokens"));
  assert.equal(result.root.deployment?.initializer, "None");
  assert.equal(result.transactionXdr, fixture.inputXdr);
});

test("direct and wrapped Counter calls decode without inventing child outcomes", async (t) => {
  for (const wrapped of [false, true]) {
    const client = await createThruputClient({
      transport: new MockTransport(),
    });
    const tx = transaction();
    const target = tx.invocation.invoked_address;
    const call = {
      target,
      entrypoint: deriveEntrypointID("Counter", "0.1.0", "get"),
      calldata: calldata(new Uint8Array()),
      gas_limit: gasAmount(100000n),
    };
    tx.invocation = wrapped
      ? DefaultWallet.v0_1.execute.call({
          address: target,
          gasLimit: gasAmount(1000000n),
          // This call mints and forwards no auth tokens.
          args: { mints: [], calls: [{ ...call, tokens: [] }] },
        }).invocation
      : { invoked_address: target, ...call };
    const bytes = serialize(tx, codec.Transaction);
    const hash = new Uint8Array(createHash("sha256").update(bytes).digest());
    t.mock.method(client, "getTransactionInput", async () => ({
      status: "available",
      transactionHash: hash,
      blockHeight: 4n,
      transactionXdr: bytes,
    }));
    t.mock.method(
      client,
      "getEffectiveContract",
      async ({
        address,
        context,
      }: {
        address: Uint8Array;
        context: "root" | "nested";
      }) => ({
        address,
        context,
        stateBlockHeight: 5n,
        selection:
          wrapped && context === "root"
            ? {
                source: "networkDefault",
                contract: {
                  hash: walletHash,
                  size: 0,
                  contractType: ContractType.kNative,
                },
              }
            : {
                source: "explicitDeployment",
                contract: {
                  hash: contractHash,
                  size: artifact.length,
                  contractType: 3,
                },
              },
      }),
    );
    t.mock.method(
      client,
      "getContractArtifact",
      async ({ hash }: { hash: Uint8Array }) => ({
        hash,
        contractXdr: serialize(
          toBase58(hash) === toBase58(walletHash) ? walletContract : contract,
          codec.Contract,
        ),
      }),
    );
    const result = await loadTransactionInput(client, toBase58(hash));
    assert.equal(result.status, "available");
    if (result.status !== "available") assert.fail();
    if (wrapped) {
      assert.equal(result.requested.length, 1);
      assert.equal(result.requested[0].output, undefined);
      assert.equal(result.requested[0].displayMethod, "Counter.get");
      assert.equal(
        result.requested[0].selector,
        "0x" + Buffer.from(call.entrypoint).toString("hex"),
      );
    } else {
      assert.match(result.root.method!, /Counter@0.1.0.get/);
      assert.deepEqual(result.root.arguments, []);
      assert.equal(result.root.displayMethod, "Counter.get");
      assert.match(
        result.root.metadata,
        /historical code identity is not established/,
      );
    }
  }
});

/** Load a direct `Counter.get` call to `deployed`, with an optional committed receipt. */
async function loadCounterGet(
  t: TestContext,
  deployed: { contract_type: ContractType.kRv32; rv32_contract: { data: Uint8Array } },
  returnData?: Uint8Array,
) {
  const client = await createThruputClient({ transport: new MockTransport() });
  const deployedHash = hashContract(deployed);
  const tx = transaction();
  tx.invocation = {
    ...tx.invocation,
    entrypoint: deriveEntrypointID("Counter", "0.1.0", "get"),
    calldata: calldata(new Uint8Array()),
  };
  const bytes = serialize(tx, codec.Transaction);
  const hash = new Uint8Array(createHash("sha256").update(bytes).digest());
  t.mock.method(client, "getTransactionInput", async () => ({
    status: "available",
    transactionHash: hash,
    blockHeight: 4n,
    transactionXdr: bytes,
  }));
  t.mock.method(
    client,
    "getEffectiveContract",
    async ({ address, context }: { address: Uint8Array; context: "root" }) => ({
      address,
      context,
      stateBlockHeight: 5n,
      selection: {
        source: "explicitDeployment",
        contract: {
          hash: deployedHash,
          size: deployed.rv32_contract.data.length,
          contractType: 3,
        },
      },
    }),
  );
  t.mock.method(client, "getContractArtifact", async () => ({
    hash: deployedHash,
    contractXdr: serialize(deployed, codec.Contract),
  }));
  const receipt = returnData && {
    transactionHash: hash,
    blockHeight: 4n,
    gasUsed: 1n,
    events: [],
    execution: { result: "return" as const, returnData },
  };
  const result = await loadTransactionInput(client, toBase58(hash), receipt);
  if (result.status !== "available") assert.fail();
  return result;
}

test("a call to a contract built before SDK 0.68 says why it is not decoded", async (t) => {
  // Counter built with SDK 0.60.1: spec schema 1.
  const result = await loadCounterGet(t, {
    contract_type: ContractType.kRv32,
    rv32_contract: {
      data: new Uint8Array(
        readFileSync(
          new URL("../../../tests/fixtures/counter-v6.rv32a", import.meta.url),
        ),
      ),
    },
  });
  assert.equal(
    result.root.metadata,
    "Built with an older SDK (spec schema 1); spec not shown.",
  );
  assert.equal(result.root.method, undefined);
});

test("a root return value reads by its declared type", async (t) => {
  // CXS writes the u64 42 as one byte.
  const result = await loadCounterGet(t, contract, new Uint8Array([42]));
  assert.equal(result.root.output, '{"kind": "return", "value": "42"}');
  assert.deepEqual(JSON.parse(result.root.output!), { kind: "return", value: "42" });
});

type WalletTokens = DefaultWallet.v0_1.ExecuteArgs["calls"][number]["tokens"];

const grantNode = (
  consumer: number,
  payload: number[],
  children: AuthTokenNode[] = [],
) =>
  ({
    consumer_address: contractAddress(new Uint8Array(32).fill(consumer)),
    payload: authTokenPayload(new Uint8Array(payload)),
    child_nodes: children,
  }) as AuthTokenNode;

async function loadNativeInput(
  t: TestContext,
  root: (target: ContractAddress) => Invocation,
  nativeId: HogexecPrecompiledNativeContracts = walletContract.native_contract_id,
) {
  const native = { ...walletContract, native_contract_id: nativeId };
  const nativeHash = hashContract(native);
  const client = await createThruputClient({ transport: new MockTransport() });
  const tx = transaction();
  tx.invocation = root(tx.invocation.invoked_address);
  const bytes = serialize(tx, codec.Transaction);
  const hash = new Uint8Array(createHash("sha256").update(bytes).digest());
  t.mock.method(client, "getTransactionInput", async () => ({
    status: "available",
    transactionHash: hash,
    blockHeight: 4n,
    transactionXdr: bytes,
  }));
  t.mock.method(
    client,
    "getEffectiveContract",
    async ({ address, context }: { address: Uint8Array; context: "root" | "nested" }) => ({
      address,
      context,
      stateBlockHeight: 5n,
      selection: {
        source: "networkDefault",
        contract: { hash: nativeHash, size: 0, contractType: ContractType.kNative },
      },
    }),
  );
  t.mock.method(client, "getContractArtifact", async () => ({
    hash: nativeHash,
    contractXdr: serialize(native, codec.Contract),
  }));
  const result = await loadTransactionInput(client, toBase58(hash));
  if (result.status !== "available") assert.fail(result.reason);
  return result;
}

for (const [name, binding] of [["ERC20", ERC20], ["ThruputToken", Token]] as const) {
  test(`native ${name} transfer uses its own input spec`, async (t) => {
    const result = await loadNativeInput(t, (target) =>
      binding.v0_1.transfer.invocation(target, gasAmount(100000n), { receiver: target, amount: 123n }),
      HogexecPrecompiledNativeContracts.kNativeContractNativeToken,
    );
    assert.equal(result.root.displayMethod, `${name}.transfer`);
    assert.equal(result.root.arguments?.[1].value, "123");
  });
}

const nativeGas = gasAmount(100000n);
for (const [method, invocation] of [
  ["ThruputTokenMint.mint", (target: ContractAddress) =>
    TokenMint.v0_1.mint.invocation(target, nativeGas, { receiver: target, amount: 1n })],
  ["ThruputTokenPermit.delete_allowance_signed", (target: ContractAddress) =>
    TokenPermit.v0_1.deleteAllowanceSigned.invocation(target, nativeGas, { grant: signedToken() })],
  ["ThruputInterfaceDiscovery.supports_interface", (target: ContractAddress) =>
    InterfaceDiscovery.v0_1.supportsInterface.invocation(target, nativeGas, { interfaceId: fixedBytes(new Uint8Array(8), 8) })],
] as const) {
  test(`previews native ${method}`, async (t) => {
    const result = await loadNativeInput(t, invocation, HogexecPrecompiledNativeContracts.kNativeContractNativeToken);
    assert.equal(result.root.displayMethod, method);
  });
}

const execute = (mints: Uint8Array[], tokens: WalletTokens[]) =>
  (target: ContractAddress) =>
    DefaultWallet.v0_1.execute.call({
      address: target,
      gasLimit: gasAmount(1000000n),
      args: {
        mints,
        calls: tokens.map((callTokens) => ({
          target,
          entrypoint: deriveEntrypointID("Counter", "0.1.0", "get"),
          calldata: calldata(new Uint8Array()),
          gas_limit: gasAmount(100000n),
          tokens: callTokens,
        })),
      },
    }).invocation;

test("wallet requests that mint and forward auth tokens show their grants", async (t) => {
  const tree = grantNode(1, [0xaa], [
    grantNode(2, [0xbb], [grantNode(3, [0xcc])]),
    grantNode(4, [0xdd]),
  ]);
  const result = await loadNativeInput(
    t,
    execute(
      [serialize(tree, codec.AuthTokenNode), new Uint8Array([1, 2, 3])],
      [
        [{ case: "Minted", value: [0n] }],
        [{ case: "Returned", value: { call: 0n, index: 0n } }],
      ],
    ),
  );
  assert.doesNotMatch(result.root.metadata, /Malformed/);
  const node = (depth: number, consumer: number, payload: string) => ({
    depth,
    consumer: toBase58(new Uint8Array(32).fill(consumer)),
    payload,
  });
  assert.deepEqual(result.mints, [
    {
      status: "decoded",
      // Depth-first, children in calldata order.
      nodes: [node(0, 1, "0xaa"), node(1, 2, "0xbb"), node(2, 3, "0xcc"), node(1, 4, "0xdd")],
    },
    { status: "unreadable", bytes: "0x010203" },
  ]);
  assert.deepEqual(
    result.requested.map((preview) => preview.tokens),
    [["Mint 1"], ["Returned token 1 of call 1"]],
  );
  assert.equal(result.truncated, false);
});

test("token references to a missing mint or a later call are marked", async (t) => {
  const result = await loadNativeInput(
    t,
    execute(
      [],
      [
        [
          { case: "Minted", value: [0n] },
          { case: "Returned", value: { call: 0n, index: 0n } },
        ],
        [{ case: "Returned", value: { call: 1n, index: 2n } }],
      ],
    ),
  );
  assert.deepEqual(
    result.requested.map((preview) => preview.tokens),
    [
      ["Mint 1 (no such mint)", "Returned token 1 of call 1 (not an earlier call)"],
      ["Returned token 3 of call 2 (not an earlier call)"],
    ],
  );
});

test("a grant tree preview stops at 128 nodes and reports truncation", async (t) => {
  // Four levels of four children: 1 + 4 + 16 + 64 + 256 nodes.
  const level = (depth: number): AuthTokenNode =>
    grantNode(depth, [], depth === 4 ? [] : Array.from({ length: 4 }, () => level(depth + 1)));
  const result = await loadNativeInput(
    t,
    execute([serialize(level(0), codec.AuthTokenNode)], []),
  );
  const [mint] = result.mints;
  if (mint.status !== "decoded") assert.fail();
  assert.equal(mint.nodes.length, 128);
  assert.equal(result.truncated, true);
});

test("only malformed wallet calldata is labelled malformed", async (t) => {
  const malformed = await loadNativeInput(t, (target) => ({
    ...execute([], [])(target),
    calldata: calldata(new Uint8Array([1, 2, 3])),
  }));
  assert.match(malformed.root.metadata, /Malformed wallet request/);
  assert.deepEqual([malformed.mints, malformed.requested], [[], []]);

  const unknown = await loadNativeInput(t, (target) => ({
    ...execute([], [])(target),
    entrypoint: deriveEntrypointID("DefaultWallet", "0.1.0", "unknown"),
  }));
  assert.doesNotMatch(unknown.root.metadata, /Malformed/);
  assert.deepEqual([unknown.mints, unknown.requested], [[], []]);
});

test("unavailable and hash-mismatched inputs do not become call previews", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  const hash = new Uint8Array(32);
  assert.equal(
    (await loadTransactionInput(client, toBase58(hash))).status,
    "unavailable",
  );
  t.mock.method(client, "getTransactionInput", async () => ({
    status: "available",
    transactionHash: hash,
    blockHeight: 4n,
    transactionXdr: new Uint8Array([1]),
  }));
  assert.equal(
    (await loadTransactionInput(client, toBase58(hash))).status,
    "unavailable",
  );
});

test("missing effective-discovery endpoints never guess a default wallet", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  const bytes = new Uint8Array(Buffer.from(fixture.inputXdr.slice(2), "hex"));
  const hash = new Uint8Array(createHash("sha256").update(bytes).digest());
  t.mock.method(client, "getTransactionInput", async () => ({
    status: "available",
    transactionHash: hash,
    blockHeight: 4n,
    transactionXdr: bytes,
  }));
  t.mock.method(client, "getEffectiveContract", async () => {
    throw new Error("Method not found");
  });
  const result = await loadTransactionInput(client, toBase58(hash));
  assert.equal(result.status, "available");
  if (result.status !== "available") assert.fail();
  assert.equal(result.root.method, undefined);
  assert.deepEqual(result.requested, []);
  assert.equal(result.transactionXdr, fixture.inputXdr);
});

test("old endpoints have a distinct unsupported-input state", async (t) => {
  const client = await createThruputClient({ transport: new MockTransport() });
  t.mock.method(client, "requireMethods", () => {
    throw new ThruputError("rpcIncompatible", "getTransactionInput unavailable", {
      context: { kind: "method" },
    });
  });
  const result = await loadTransactionInput(
    client,
    toBase58(new Uint8Array(32)),
  );
  assert.deepEqual(result, {
    status: "unavailable",
    reason: "Transaction input is not supported by this endpoint.",
  });
});
