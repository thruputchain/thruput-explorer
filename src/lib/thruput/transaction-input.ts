import { NATIVE_DECIMALS } from "./client";
import {
  deriveEntrypointID,
  hashFromBase58,
  hashContract,
  toBase58,
  toHex0x,
  formatUnits,
  isThruputError,
  type ThruputClient,
  type TransactionReceipt,
} from "@thruputchain/client";
import {
  getEffectiveContractSpec,
  readTransactionInput,
  describeDefaultWalletRequests,
  type WalletMint,
  type WalletRequestDescription,
} from "@thruputchain/client/actions";
import {
  createContractCallDecoder,
  specIdKey,
  type ContractSpec,
} from "@thruputchain/client/contract";
import {
  DefaultWalletSpec, ERC20Spec, ERC20PermitSpec, InterfaceDiscoverySpec, TokenSpec, TokenPermitSpec,
} from "@thruputchain/client/contracts";
import {
  ContractType,
  HogexecPrecompiledNativeContracts,
  type AuthTokenNode,
  type Invocation,
} from "@thruputchain/protocol";

import {
  formatArgumentValue,
  definitionId,
  formatContractType,
  formatSpecValue,
  unsupportedSchemaNotice,
  type SpecArgumentView,
} from "./spec-format";
import { DisplayBudget } from "./display-budget";
import { metadataFailure } from "./metadata-failure";

export interface CallPreview {
  target: string;
  selector: string;
  calldata: string;
  gasLimit: string;
  metadata: string;
  method?: string;
  displayMethod?: string;
  source?: "current" | "native";
  arguments?: SpecArgumentView[];
  deployment?: { hash: string; funding: string; initializer: string };
  args?: string;
  output?: string;
  /** Auth tokens the wallet request forwards to this call, in calldata order. */
  tokens?: string[];
}

/** One auth token node; depth 0 is the root of a mint. */
export interface GrantNodeView {
  depth: number;
  consumer: string;
  payload: string;
}

/** An auth token that a wallet request mints, in calldata order. */
export type MintView =
  | { status: "decoded"; nodes: GrantNodeView[] }
  | { status: "unreadable"; bytes: string };

export type TransactionInputView =
  | { status: "unavailable"; reason: string }
  | {
      status: "available";
      blockHeight: string;
      transactionXdr: string;
      root: CallPreview;
      mints: MintView[];
      requested: CallPreview[];
      omitted: number;
      truncated?: boolean;
    };

const REQUESTED_CALL_LIMIT = 32;
const GRANT_NODE_LIMIT = 128;

const nativeHash = (id: number) =>
  toBase58(
    hashContract({
      contract_type: ContractType.kNative,
      native_contract_id: id,
    }),
  );
const walletHash = nativeHash(
  HogexecPrecompiledNativeContracts.kNativeContractDefaultWallet,
);
const tokenHash = nativeHash(
  HogexecPrecompiledNativeContracts.kNativeContractNativeToken,
);

/** Flatten a minted grant tree depth-first; an unreadable mint keeps its bytes. */
function describeMint(mint: WalletMint, budget: DisplayBudget): MintView {
  if (mint.kind === "unreadable")
    return { status: "unreadable", bytes: budget.text(toHex0x(mint.bytes)) };
  const nodes: { node: AuthTokenNode; depth: number }[] = [];
  const pending = [{ node: mint.node, depth: 0 }];
  while (pending.length > 0 && nodes.length < GRANT_NODE_LIMIT) {
    const next = pending.pop()!;
    nodes.push(next);
    for (const child of [...next.node.child_nodes].reverse())
      pending.push({ node: child, depth: next.depth + 1 });
  }
  if (pending.length > 0) budget.truncated = true;
  return {
    status: "decoded",
    nodes: budget.rows(nodes, ({ node, depth }) => ({
      depth,
      consumer: toBase58(node.consumer_address),
      payload: budget.text(toHex0x(node.payload)),
    })),
  };
}

const nativeTokenSpecs = new Map<string, ContractSpec>();
const nativeInterfaces = new Set([
  "ERC20", "ERC20Permit", "ThruputToken", "ThruputTokenMint",
  "ThruputTokenPermit", "ThruputInterfaceDiscovery",
]);
for (const spec of [ERC20Spec, ERC20PermitSpec, TokenSpec, TokenPermitSpec, InterfaceDiscoverySpec]) {
  for (const iface of spec.interfaces) {
    if (!nativeInterfaces.has(iface.name)) continue;
    for (const method of iface.methods) {
      nativeTokenSpecs.set(toHex0x(deriveEntrypointID(iface.name, iface.vers, method.name)), spec);
    }
  }
}

/** Input identity is verified; spec selection remains a separately labelled preview. */
export async function loadTransactionInput(
  client: ThruputClient,
  hash: string,
  receipt?: TransactionReceipt | null,
  budget = new DisplayBudget(),
): Promise<TransactionInputView> {
  try {
    const input = await readTransactionInput(client, {
      transactionHash: hashFromBase58(hash),
    });
    if (!("status" in input))
      return {
        status: "unavailable",
        reason: "Unsupported transaction input response.",
      };
    if (input.status === "unavailable")
      return {
        status: "unavailable",
        reason:
          "Original input is not retained. This does not prove nonexecution.",
      };
    // The input and the receipt must name the same commitment height.
    if (receipt && input.blockHeight !== receipt.blockHeight)
      return { status: "unavailable", reason: "Input verification failed." };
    const cache = new Map<
      string,
      ReturnType<typeof getEffectiveContractSpec>
    >();
    const describe = async (invocation: Invocation, root: boolean) => {
      const view: CallPreview = {
        target: toBase58(invocation.invoked_address),
        selector: toHex0x(invocation.entrypoint),
        calldata: toHex0x(invocation.calldata),
        gasLimit: invocation.gas_limit.toString(),
        metadata: "Metadata unavailable; raw input preserved.",
      };
      let wallet = false;
      try {
        const context = root ? "root" : "nested";
        const key = `${context}:${view.target}`;
        let pending = cache.get(key);
        if (!pending) {
          pending = getEffectiveContractSpec(client, {
            address: invocation.invoked_address,
            context,
          });
          cache.set(key, pending);
        }
        const result = await pending;
        const selection = result.selection;
        if (selection && !("contract" in selection))
          throw new Error("Unsupported effective contract selection");
        const deployment = selection?.contract;
        let spec: ContractSpec | undefined;
        if (result.artifactSpec?.kind === "spec") {
          spec = result.artifactSpec.spec;
          view.source = "current";
          view.metadata = `Current ${selection?.source} spec ${toBase58(deployment!.hash)} at block ${result.stateBlockHeight}; historical code identity is not established.`;
        } else if (deployment) {
          const hash = toBase58(deployment.hash);
          if (hash === walletHash) {
            spec = DefaultWalletSpec;
            wallet = true;
          }
          if (hash === tokenHash) spec = nativeTokenSpecs.get(view.selector);
          if (spec) view.source = "native";
          view.metadata = spec
            ? "Built-in native ABI preview; native identity does not authenticate runtime code or historical behavior."
            : result.artifactSpec?.kind === "unsupportedSchema"
              ? unsupportedSchemaNotice(result.artifactSpec.schemaVersion)
                  .short
              : `Metadata: ${result.artifactSpec?.kind ?? "unavailable"}.`;
        } else {
          view.metadata =
            "No current deployment. A requested call may refer to a transaction-local deployment.";
        }
        if (spec) {
          const definitions = new Map(
            spec.type_defs.map((definition) => [
              specIdKey(definitionId(definition)),
              definition,
            ]),
          );
          const decoded = createContractCallDecoder(spec)(invocation);
          if (decoded) {
            view.method = budget.text(
              `${decoded.interfaceName}@${decoded.interfaceVersion}.${decoded.methodName}`,
            );
            view.displayMethod = budget.text(
              `${decoded.interfaceName}.${decoded.methodName}`,
            );
            const method = spec.interfaces
              .find(
                (iface) =>
                  iface.name === decoded.interfaceName &&
                  iface.vers === decoded.interfaceVersion,
              )
              ?.methods.find((method) => method.name === decoded.methodName);
            const args = decoded.args ?? {};
            view.arguments = budget.rows(method?.args ?? [], (arg) => ({
              name: budget.text(arg.name),
              type: formatContractType(arg.ty, 0, budget),
              value: formatArgumentValue(
                args[arg.name],
                arg.ty,
                budget,
                definitions,
              ),
            }));
            if (
              wallet &&
              decoded.methodName === "deploy" &&
              args.contract_hash instanceof Uint8Array &&
              typeof args.amount === "bigint"
            ) {
              view.deployment = {
                hash: toBase58(args.contract_hash),
                funding: `${formatUnits(args.amount, NATIVE_DECIMALS)} native tokens`,
                initializer:
                  args.initializer === null
                    ? "None"
                    : formatSpecValue(args.initializer, budget),
              };
            }
            if (root && receipt) {
              const outcome = decoded.method.decodeReceiptOutcome(receipt);
              // A return value reads by its declared type, like the arguments,
              // and stays JSON: every value is quoted.
              view.output =
                outcome.kind === "return" && method
                  ? `{"kind": "return", "value": ${formatSpecValue(outcome.value, budget, method.return_type, definitions)}}`
                  : formatSpecValue(outcome, budget);
            }
          } else view.metadata += " Unknown selector.";
        }
      } catch (error) {
        view.metadata = metadataFailure(error);
      }
      return { view, wallet };
    };
    const root = await describe(input.transaction.invocation, true);
    let request: WalletRequestDescription | null = null;
    if (root.wallet) {
      try {
        request = describeDefaultWalletRequests(input.transaction.invocation);
      } catch {
        root.view.metadata += " Malformed wallet request.";
      }
    }
    // Mints render first, so they use the display budget before the calls.
    const mints = budget.rows(request?.mints ?? [], (mint) =>
      describeMint(mint, budget),
    );
    const mintCount = BigInt(request?.mints.length ?? 0);
    const calls = request?.calls ?? [];
    const previewed = calls.slice(0, REQUESTED_CALL_LIMIT);
    // Bound metadata fan-out, including attacker-controlled wallet call counts.
    const requested: CallPreview[] = [];
    for (let offset = 0; offset < previewed.length; offset += 4) {
      const batch = await Promise.all(
        previewed
          .slice(offset, offset + 4)
          .map((call) => describe(call.invocation, false)),
      );
      requested.push(...batch.map((value) => value.view));
    }
    requested.forEach((view, index) => {
      const tokens = previewed[index].tokens;
      if (tokens.length > 0)
        view.tokens = budget.rows(tokens, (token) => {
          // Calldata can name a mint or call that does not exist; say so.
          if (token.case === "Minted") {
            const mint = token.value[0];
            return `Mint ${mint + 1n}${mint < mintCount ? "" : " (no such mint)"}`;
          }
          const { call, index: position } = token.value;
          return `Returned token ${position + 1n} of call ${call + 1n}${call < BigInt(index) ? "" : " (not an earlier call)"}`;
        });
    });
    return {
      status: "available",
      blockHeight: input.blockHeight.toString(),
      transactionXdr: toHex0x(input.transactionXdr),
      root: root.view,
      mints,
      requested,
      omitted: Math.max(0, calls.length - REQUESTED_CALL_LIMIT),
      truncated: budget.truncated,
    };
  } catch (error) {
    return {
      status: "unavailable",
      reason:
        isThruputError(error, "contractVerificationFailed")
          ? "Input verification failed."
          : isThruputError(error, "rpcIncompatible")
            ? "Transaction input is not supported by this endpoint."
            : "Input could not be retrieved.",
    };
  }
}
