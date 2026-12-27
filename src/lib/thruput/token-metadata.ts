import { addressFromBase58, type ThruputClient } from "@thruputchain/client";
import { ERC20Metadata, TokenMetadata as StandardMetadata, needsTokenFallback } from "@thruputchain/client/contracts";

import { NATIVE_DECIMALS, NATIVE_TOKEN_ADDRESS } from "./client";

export type TokenMetadata = {
  name?: string;
  symbol?: string;
  decimals?: number;
};

const MAX_DISPLAY_DECIMALS = 30;
const BUILT_IN_TOKEN_METADATA: Record<string, TokenMetadata> = {
  [NATIVE_TOKEN_ADDRESS]: { name: "Native token", symbol: "native tokens", decimals: NATIVE_DECIMALS },
};

export function getBuiltInTokenMetadata(address: string): TokenMetadata | undefined {
  return BUILT_IN_TOKEN_METADATA[address];
}

export async function getTokenMetadata(client: ThruputClient, address: string): Promise<TokenMetadata | undefined> {
  // The native token is a precompile without ERC20Metadata entrypoints.
  const builtIn = getBuiltInTokenMetadata(address);
  if (builtIn) return builtIn;
  const contract = addressFromBase58(address);
  const erc20 = await readMetadata(client, contract, ERC20Metadata.v0_1);
  if (!erc20?.retry) return erc20?.fields;
  const token = await readMetadata(client, contract, StandardMetadata.v0_1);
  if (!token?.fields) return erc20.fields;
  if (!erc20.fields) return token.fields;
  if (token.height !== erc20.height) {
    return erc20.fields.decimals === undefined && token.fields.decimals !== undefined ? token.fields : erc20.fields;
  }
  return {
    name: token.fields.name ?? erc20.fields.name,
    symbol: token.fields.symbol ?? erc20.fields.symbol,
    decimals: token.fields.decimals ?? erc20.fields.decimals,
  };
}

async function readMetadata(
  client: ThruputClient,
  contract: ReturnType<typeof addressFromBase58>,
  metadata: typeof ERC20Metadata.v0_1 | typeof StandardMetadata.v0_1,
) {
  const response = await client.readViews({ calls: [
    metadata.name.viewRequest({ address: contract }),
    metadata.symbol.viewRequest({ address: contract }),
    metadata.decimals.viewRequest({ address: contract }),
  ] }).catch(() => undefined);
  if (!response) return undefined;
  const [nameResult, symbolResult, decimalsResult] = response.results;
  const name = nameResult.kind === "return" ? nameResult.value : undefined;
  const symbol = symbolResult.kind === "return" ? symbolResult.value : undefined;
  const decimals = decimalsResult.kind === "return" ? decimalsResult.value : undefined;

  return {
    height: response.stateBlockHeight,
    retry: symbolResult.kind !== "unsupported" && decimalsResult.kind !== "unsupported" &&
      (needsTokenFallback(symbolResult) || needsTokenFallback(decimalsResult)),
    fields: name == null && symbol == null && decimals == null ? undefined : {
      name: name ?? undefined,
      symbol: symbol ?? undefined,
      decimals: normalizeDecimals(decimals),
    },
  };
}

function normalizeDecimals(value: bigint | null | undefined) {
  if (value == null) return undefined;
  if (value < BigInt(0) || value > BigInt(MAX_DISPLAY_DECIMALS)) return undefined;
  return Number(value);
}
