import { formatUnits, toBase58, type EmittedEvent } from "@thruputchain/client";
import {
  decodeERC20Event, decodeTokenEvent as decodeStandardEvent,
  thruput_erc20_if, thruput_token_if,
} from "@thruputchain/client/contracts";

import type { TokenMetadata } from "./token-metadata";
import type { DecodedEventView } from "./types";

const transfer = thruput_erc20_if.v0_1.events.TransferEvent;

export function transferFilter(input: Parameters<typeof transfer.filter>[0]) {
  const filter = transfer.filter(input);
  return {
    ...filter,
    topics: { ...filter.topics, topic0: [transfer.signature, thruput_token_if.v0_1.events.TransferEvent.signature] },
  };
}

export function decodeTokenEvent(
  event: EmittedEvent,
  metadata?: TokenMetadata,
): DecodedEventView | undefined {
  let decoded;
  let legacy;
  try {
    legacy = decodeERC20Event(event);
    decoded = legacy ?? decodeStandardEvent(event);
  } catch {
    return undefined;
  }

  if (decoded?.name !== "TransferEvent" && decoded?.name !== "MintEvent" && decoded?.name !== "BurnEvent") return undefined;
  const rawAmount = decoded.fields.amount.toString();
  const decimals = metadata?.decimals ?? 0;
  const amount = formatUnits(decoded.fields.amount, decimals >= 0 && decimals <= MAX_DISPLAY_DECIMALS ? decimals : 0);
  const value = { rawAmount, amount, symbol: metadata?.symbol };
  if (decoded.name === "BurnEvent") {
    return { kind: "token-burn", name: "Burn", from: toBase58(decoded.topics.from), ...value };
  }
  const to = toBase58(decoded.topics.to);
  if (decoded.name === "MintEvent") {
    return { kind: "token-mint", name: "Mint", to, ...value };
  }
  const from = toBase58(decoded.topics.from);
  // Older ERC20 deployments used the zero address for supply changes.
  if (legacy && from === ZERO_CONTRACT_ADDRESS) return { kind: "token-mint", name: "Mint", to, ...value };
  if (legacy && to === ZERO_CONTRACT_ADDRESS) return { kind: "token-burn", name: "Burn", from, ...value };
  return { kind: "token-transfer", name: "Transfer", from, to, ...value };
}

const ZERO_CONTRACT_ADDRESS = "11111111111111111111111111111111";
const MAX_DISPLAY_DECIMALS = 30;
