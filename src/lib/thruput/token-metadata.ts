import { addressFromBase58, type ThruputClient } from "@thruputchain/client";
import { StandardToken } from "@thruputchain/client/contracts";

import { NATIVE_TOKEN_ADDRESS } from "./client";

export type TokenMetadata = {
  name?: string;
  symbol?: string;
  decimals?: number;
};

const MAX_DISPLAY_DECIMALS = 30;
const BUILT_IN_TOKEN_METADATA: Record<string, TokenMetadata> = {
  [NATIVE_TOKEN_ADDRESS]: { name: "Native token", symbol: "native tokens", decimals: 7 },
};

export function getBuiltInTokenMetadata(address: string): TokenMetadata | undefined {
  return BUILT_IN_TOKEN_METADATA[address];
}

export async function getTokenMetadata(client: ThruputClient, address: string): Promise<TokenMetadata | undefined> {
  // Keep the network display unit until a native symbol is agreed.
  const builtIn = getBuiltInTokenMetadata(address);
  if (builtIn) return builtIn;
  const contract = addressFromBase58(address);
  const response = await client.readViews({ calls: [
    StandardToken.discoveryRequest(contract),
    StandardToken.name.viewRequest({ address: contract }),
    StandardToken.symbol.viewRequest({ address: contract }),
    StandardToken.decimals.viewRequest({ address: contract }),
  ] }).catch(() => undefined);
  if (!response) return undefined;
  const [support, nameResult, symbolResult, decimalsResult] = response.results;
  if (support.kind !== "return" || !StandardToken.isSupported(support.value)) return undefined;
  const name = nameResult.kind === "return" ? nameResult.value : undefined;
  const symbol = symbolResult.kind === "return" ? symbolResult.value : undefined;
  const decimals = decimalsResult.kind === "return" ? decimalsResult.value : undefined;

  // Preserve readable labels even when the scale cannot be verified.
  // An absent scale leaves amounts in base units.
  if (name == null && symbol == null && decimals == null) return undefined;
  return { name, symbol, decimals: normalizeDecimals(decimals) };
}

function normalizeDecimals(value: bigint | null | undefined) {
  if (value == null) return undefined;
  if (value < BigInt(0) || value > BigInt(MAX_DISPLAY_DECIMALS)) return undefined;
  return Number(value);
}
