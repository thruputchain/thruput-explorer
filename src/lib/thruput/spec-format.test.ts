import assert from "node:assert/strict";
import { test } from "node:test";
import { toBase58 } from "@thruputchain/client";
import {
  ContractTypeDefKind,
  ContractTypeKind,
  ContractUnionCaseKind,
  specIdKey,
  type ContractSpecId,
  type ContractType,
  type ContractTypeDef,
} from "@thruputchain/client/contract";
import { contractSpecString as s } from "@thruputchain/contract-spec";
import {
  definitionId,
  formatArgumentValue,
  formatContractType,
  formatDefinition,
  formatSpecValue,
  formatFields,
  unsupportedSchemaNotice,
} from "./spec-format";
import { DisplayBudget, PAGE_BYTES, VALUE_BYTES } from "./display-budget";

test("formatting stops traversal before expanding hostile values", () => {
  const budget = new DisplayBudget();
  const values = Array(100_000).fill("🙂".repeat(100));
  Object.defineProperty(values, 1000, {
    get() {
      throw new Error("visited beyond output limit");
    },
  });
  const text = formatSpecValue(values, budget);
  assert.ok(Buffer.byteLength(text) <= VALUE_BYTES);
  assert.ok(text.endsWith("… [truncated]"));
  assert.ok(!text.includes("�"));
  assert.equal(budget.truncated, true);
});

test("one shared budget bounds total output and row count", () => {
  const budget = new DisplayBudget();
  let bytes = 0;
  for (let i = 0; i < 1000; i++)
    bytes += Buffer.byteLength(budget.text("x".repeat(10000)));
  assert.ok(bytes <= PAGE_BYTES);
  assert.ok(budget.remaining >= 0);
  assert.equal(
    new DisplayBudget().rows(Array(1000).fill(0), () => "").length,
    128,
  );
});

test("wide spec types and field names are bounded before joining", () => {
  const budget = new DisplayBudget();
  const type: ContractType = {
    v: ContractTypeKind.Tuple,
    tuple: Array(100_000).fill({ v: ContractTypeKind.U64 }),
  };
  assert.ok(
    Buffer.byteLength(formatContractType(type, 0, budget)) <= VALUE_BYTES,
  );
  const fields = Array(100_000).fill({ name: "x".repeat(1024), ty: type });
  assert.ok(Buffer.byteLength(formatFields(fields, budget)) <= VALUE_BYTES);
  assert.equal(budget.truncated, true);
});

test("nested addresses use base58 inside options and containers", () => {
  const address = new Uint8Array(32).fill(7);
  const text = formatArgumentValue([address], {
    v: ContractTypeKind.Option,
    option_inner: {
      v: ContractTypeKind.Vector,
      vector: { element: { v: ContractTypeKind.Address }, max_len: 10n },
    },
  });
  assert.equal(text, `["${toBase58(address)}"]`);
});

test("argument display preserves wide integers and formats addresses consistently", () => {
  const address = new Uint8Array(32).fill(7);
  assert.equal(
    formatArgumentValue(address, { v: ContractTypeKind.Address }),
    toBase58(address),
  );
  assert.equal(
    formatArgumentValue(18446744073709551615n, { v: ContractTypeKind.U64 }),
    "18446744073709551615",
  );
  assert.equal(formatArgumentValue("", { v: ContractTypeKind.String, max_len: 0n }), '""');
  assert.equal(
    formatArgumentValue(false, { v: ContractTypeKind.Bool }),
    "false",
  );
  assert.equal(
    formatArgumentValue(null, {
      v: ContractTypeKind.Option,
      option_inner: { v: ContractTypeKind.U64 },
    }),
    "null",
  );
});

test("string labels distinguish empty, bounded and unbounded UTF-8 strings", () => {
  const string = (max_len: bigint): ContractType => ({ v: ContractTypeKind.String, max_len });
  assert.equal(formatContractType(string(0n)), "string (max 0 bytes)");
  assert.equal(formatContractType(string(0xffff_ffffn)), "string");
  assert.equal(
    formatContractType({ v: ContractTypeKind.Option, option_inner: string(160n) }),
    "Option<string (max 160 bytes)>",
  );
});

test("nested type labels retain bounds without unbounded expansion", () => {
  let type: ContractType = {
    v: ContractTypeKind.Vector,
    vector: {
      element: { v: ContractTypeKind.U64 },
      max_len: 9007199254740993n,
    },
  };
  assert.equal(formatContractType(type), "Vector<u64, 9007199254740993>");
  for (let i = 0; i < 40; i++)
    type = { v: ContractTypeKind.Option, option_inner: type };
  assert.ok(formatContractType(type).includes("…"));
});

const id = (declared: string): ContractSpecId => ({
  crate_name: s("demo"),
  major: s("1"),
  module_path: s("demo"),
  declared: s(declared),
});
const named = (declared: string, ...args: ContractType[]): ContractType => ({
  v: ContractTypeKind.Named,
  named: { name: id(declared), args },
});
const param = (name: string): ContractType => ({
  v: ContractTypeKind.TypeParam,
  type_param: s(name),
});
const address: ContractType = { v: ContractTypeKind.Address };
const opaque: ContractType = { v: ContractTypeKind.Opaque };
const encoded = (inner: ContractType): ContractType => ({
  v: ContractTypeKind.Encoded,
  encoded_inner: inner,
});
const struct = (
  declared: string,
  typeParams: string[],
  fields: [string, ContractType][],
): ContractTypeDef => ({
  v: ContractTypeDefKind.TypeDefStruct,
  struct_def: {
    name: id(declared),
    type_params: typeParams.map(s),
    fields: fields.map(([name, ty]) => ({ name: s(name), ty })),
  },
});

// Operation<T> { nonce: u64, body: Encoded<T> }; Signed<U> { signer: U, op: Operation<U> };
// Either<T> = Left(T) | Right(Vector<T>).
const definitions = new Map(
  [
    struct(
      "Operation",
      ["T"],
      [
        ["nonce", { v: ContractTypeKind.U64 }],
        ["body", encoded(param("T"))],
      ],
    ),
    struct(
      "Signed",
      ["U"],
      [
        ["signer", param("U")],
        ["op", named("Operation", param("U"))],
      ],
    ),
    {
      v: ContractTypeDefKind.TypeDefUnion,
      union_def: {
        name: id("Either"),
        type_params: [s("T")],
        cases: [
          {
            name: s("Left"),
            discriminant: 0n,
            case_type: {
              v: ContractUnionCaseKind.UnionCaseTuple,
              tuple: [param("T")],
            },
          },
          {
            name: s("Right"),
            discriminant: 1n,
            case_type: {
              v: ContractUnionCaseKind.UnionCaseStruct,
              struct_fields: [
                {
                  name: s("all"),
                  ty: {
                    v: ContractTypeKind.Vector,
                    vector: { element: param("T"), max_len: 4n },
                  },
                },
              ],
            },
          },
        ],
      },
    } satisfies ContractTypeDef,
  ].map((definition) => [specIdKey(definitionId(definition)), definition]),
);

test("generic, encoded, opaque and AnyOf types read the way thruput inspect writes them", () => {
  assert.equal(
    formatContractType(named("Operation", named("WalletRequest"))),
    "Operation<WalletRequest>",
  );
  assert.equal(
    formatContractType(named("Pair", address, param("T"))),
    "Pair<address, T>",
  );
  assert.equal(formatContractType(encoded(param("T"))), "Encoded<T>");
  assert.equal(formatContractType(encoded(opaque)), "Encoded<Opaque>");
  assert.equal(
    formatContractType({
      v: ContractTypeKind.SignedToken,
      signed_token_payload: {
        v: ContractTypeKind.AnyOf,
        any_of: [named("DeleteAllowanceGrant"), named("PermitGrant")],
      },
    }),
    "SignedToken<AnyOf<(DeleteAllowanceGrant, PermitGrant)>>",
  );
  assert.equal(
    formatContractType({
      v: ContractTypeKind.SignedToken,
      signed_token_payload: opaque,
    }),
    "SignedToken<Opaque>",
  );
});

test("a generic definition shows its type parameters", () => {
  const operation = formatDefinition(
    definitions.get(specIdKey(id("Operation")))!,
  );
  assert.equal(operation.name, "Operation<T>");
  assert.equal(operation.identity, "demo::Operation (demo@1)");
  assert.deepEqual(operation.members, ["nonce: u64", "body: Encoded<T>"]);
  assert.deepEqual(
    formatDefinition(definitions.get(specIdKey(id("Either")))!).members,
    ["Left(T) = 0", "Right { all: Vector<T, 4> } = 1"],
  );
});

test("values of a generic type use the instance's type arguments", () => {
  const signer = new Uint8Array(32).fill(7);
  const body = new Uint8Array(32).fill(8);
  // Signed<address> passes its argument on to Operation<U>, so body is Encoded<address>.
  assert.equal(
    formatSpecValue(
      { signer, op: { nonce: 9n, body } },
      undefined,
      named("Signed", address),
      definitions,
    ),
    `{"signer": "${toBase58(signer)}", "op": {"nonce": "9", "body": "${toBase58(body)}"}}`,
  );
  // An Encoded<Opaque> value is bytes.
  assert.equal(
    formatSpecValue(
      { nonce: 1n, body: new Uint8Array([0xab, 0xcd]) },
      undefined,
      named("Operation", opaque),
      definitions,
    ),
    '{"nonce": "1", "body": "0xabcd"}',
  );
  assert.equal(
    formatSpecValue(
      { case: "Left", value: [signer] },
      undefined,
      named("Either", address),
      definitions,
    ),
    `{"case": "Left", "value": ["${toBase58(signer)}"]}`,
  );
  assert.equal(
    formatSpecValue(
      { case: "Right", value: { all: [signer] } },
      undefined,
      named("Either", address),
      definitions,
    ),
    `{"case": "Right", "value": {"all": ["${toBase58(signer)}"]}}`,
  );
  // Without an argument, a type parameter's value keeps its plain form.
  assert.equal(
    formatSpecValue(
      { case: "Left", value: [signer] },
      undefined,
      named("Either"),
      definitions,
    ),
    `{"case": "Left", "value": ["0x${"07".repeat(32)}"]}`,
  );
});

test("an argument that is a generic instance keeps the scope it was written in", () => {
  const scoped = new Map([
    ...definitions,
    ...[
      // Box<B> { b: B, maybe: Option<B> }; Outer<X> { inner: Box<Operation<X>> }.
      struct(
        "Box",
        ["B"],
        [
          ["b", param("B")],
          ["maybe", { v: ContractTypeKind.Option, option_inner: param("B") }],
        ],
      ),
      struct("Outer", ["X"], [["inner", named("Box", named("Operation", param("X")))]]),
      struct(
        "Pair",
        ["L", "R"],
        [
          ["left", param("L")],
          ["right", param("R")],
        ],
      ),
    ].map((definition) => [specIdKey(definitionId(definition)), definition] as const),
  ]);
  const key = new Uint8Array(32).fill(7);
  const op = { nonce: 1n, body: key };
  // inner.b is Operation<X> read in Outer's scope, so its body is Encoded<address>.
  assert.equal(
    formatSpecValue(
      { inner: { b: op, maybe: op } },
      undefined,
      named("Outer", address),
      scoped,
    ),
    `{"inner": {"b": {"nonce": "1", "body": "${toBase58(key)}"}, "maybe": {"nonce": "1", "body": "${toBase58(key)}"}}}`,
  );
  // A parameter with no argument keeps the plain form.
  assert.equal(
    formatSpecValue({ left: key, right: key }, undefined, named("Pair", address), scoped),
    `{"left": "${toBase58(key)}", "right": "0x${"07".repeat(32)}"}`,
  );
});

test("a spec schema notice names an older SDK only for an older schema", () => {
  assert.match(unsupportedSchemaNotice(1).full, /older SDK \(spec schema 1\)/);
  assert.match(unsupportedSchemaNotice(1).short, /older SDK/);
  assert.match(unsupportedSchemaNotice(2).full, /older SDK/);
  assert.doesNotMatch(unsupportedSchemaNotice(4).full, /older SDK/);
  assert.match(unsupportedSchemaNotice(4).full, /spec schema 4/);
});
