import { formatUnits, toBase58, type EmittedEvent } from "@thruputchain/client";
import {
  decodeERC20Event, decodeTokenEvent as decodeStandardEvent,
  tokenTransferEvent,
} from "@thruputchain/client/contracts";

import type { TokenMetadata } from "./token-metadata";
import type { DecodedEventView } from "./types";

export const transferFilter = tokenTransferEvent.filter;

export function decodeTokenEvent(
  event: EmittedEvent,
  metadata?: TokenMetadata,
): DecodedEventView | undefined {
  let decoded;
  try {
    decoded = decodeERC20Event(event) ?? decodeStandardEvent(event);
  } catch {
    return undefined;
  }

  if (decoded?.name !== "TransferEvent" && decoded?.name !== "MintEvent" && decoded?.name !== "BurnEvent") return undefined;
  if (decoded.fields.amount < 0n) return undefined;
  const rawAmount = decoded.fields.amount.toString();
  const decimals = metadata?.decimals;
  const scaled = decimals !== undefined && decimals >= 0 && decimals <= MAX_DISPLAY_DECIMALS;
  const amount = scaled ? formatUnits(decoded.fields.amount, decimals) : rawAmount;
  const value = { rawAmount, amount, symbol: scaled ? metadata?.symbol : "base units" };
  if (decoded.name === "BurnEvent") {
    return { kind: "token-burn", name: "Burn", from: toBase58(decoded.topics.from), ...value };
  }
  const to = toBase58(decoded.topics.to);
  if (decoded.name === "MintEvent") {
    return { kind: "token-mint", name: "Mint", to, ...value };
  }
  const from = toBase58(decoded.topics.from);
  return { kind: "token-transfer", name: "Transfer", from, to, ...value };
}

const MAX_DISPLAY_DECIMALS = 30;
