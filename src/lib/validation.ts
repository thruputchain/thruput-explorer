import { fixedFromBase58, parseAddress, toBase58 } from "@thruputchain/client";

export const SEARCH_INPUT_MESSAGE = "Enter a block height, a base58 transaction hash, or an address (base58 or StrKey).";

export function isBlockHeight(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const height = value.trim();
  return /^(0|[1-9][0-9]{0,18})$/.test(height) && BigInt(height) <= 9_223_372_036_854_775_807n;
}

export function isTransactionHash(value: string) {
  try {
    fixedFromBase58(value.trim(), 32);
    return true;
  } catch {
    return false;
  }
}

export function normalizeTransactionHash(value: string) {
  return value.trim();
}

/** Parse a base58 or Z StrKey address. Returns the canonical base58 form, or undefined if the input is not an address. */
export function parseContractAddress(value: string): string | undefined {
  try {
    return toBase58(parseAddress(value.trim()));
  } catch {
    return undefined;
  }
}
