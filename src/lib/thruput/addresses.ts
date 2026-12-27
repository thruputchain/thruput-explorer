import { addressFromBase58, toBase58, toHex0x, type ThruputClient, type IdentifiedEvent } from "@thruputchain/client";

import { parseContractAddress } from "@/lib/validation";

import { createExplorerThruputClient, getExplorerRpcConfig, historyPageLimit } from "./client";
import { getNativeBalance, type NativeBalanceView } from "./native-balance";
import { toRpcFailure } from "./rpc";
import { decodeTokenEvent, transferFilter } from "./token-events";
import { getTokenMetadata, type TokenMetadata } from "./token-metadata";
import type { DecodedEventView, RpcFailure } from "./types";
import { loadContractSpec, type ContractSpecView } from "./contract-spec";

const ADDRESS_TX_LIMIT = 25;
const ADDRESS_EVENT_LIMIT = 25;

export type AddressPageData =
  | {
      status: "malformed";
      address: string;
      rpcUrl: string;
      reason: string;
    }
  | {
      status: "unavailable";
      address: string;
      rpcUrl: string;
      error: RpcFailure;
    }
  | {
      status: "ok";
      address: string;
      rpcUrl: string;
      label?: string;
      badges: string[];
      metadata?: TokenMetadata;
      contractSpec: ContractSpecView;
      nativeBalance?: NativeBalanceView;
      transactions: AddressTransactionRefView[];
      transactionsError?: RpcFailure;
      transactionHistoryPartial: boolean;
      nativeTokenTransfers: AddressEventView[];
      nativeTokenTransfersError?: RpcFailure;
      contractEvents: AddressEventView[];
      contractEventsError?: RpcFailure;
    };

export type AddressTransactionRefView = {
  txHash: string;
  height: string;
};

export type AddressEventView = {
  txHash: string;
  blockHeight: string;
  sequenceNumber: number;
  contractAddress: string;
  contractName?: string;
  decoded?: DecodedEventView;
  topics: string[];
  data: string;
};

export async function loadAddressPageData(addressInput: string): Promise<AddressPageData> {
  const address = parseContractAddress(addressInput);
  const { rpcUrl, nativeToken } = getExplorerRpcConfig();

  if (!address) {
    return { status: "malformed", address: addressInput.trim(), rpcUrl, reason: "Malformed address" };
  }

  try {
    const { client } = await createExplorerThruputClient();
    const contractAddress = addressFromBase58(address);
    const nativeTokenAddress = addressFromBase58(nativeToken.address);
    const nativeTokenMetadata = { name: nativeToken.name, symbol: nativeToken.symbol, decimals: nativeToken.decimals } satisfies TokenMetadata;
    const nativeTokenTransfersRequest = loadNativeTransfers(client, contractAddress, nativeTokenAddress);

    const contractEventsRequest = client
      .getEvents({ filters: [{ addresses: [contractAddress] }], start: { order: "descending", anchor: { kind: "atEnd" } }, limit: historyPageLimit(client, "events", ADDRESS_EVENT_LIMIT) })
      .then((page) => ({ events: page.events, error: undefined }))
      .catch((error: unknown) => ({ events: [], error: toRpcFailure(error) }));

    const [nativeBalance, metadata, rootTransactionsResult, nativeTokenTransfersResult, contractEventsResult, contractSpec] = await Promise.all([
      getNativeBalance(client, address),
      getTokenMetadata(client, address).catch(() => undefined),
      client
        .getTransactionsByRootAddress({ address: contractAddress, start: { order: "descending", anchor: { kind: "atEnd" } }, limit: historyPageLimit(client, "transactions", ADDRESS_TX_LIMIT) })
        .then((page) => ({ refs: page.transactions, error: undefined }))
        .catch((error: unknown) => ({ refs: [], error: toRpcFailure(error) })),
      nativeTokenTransfersRequest,
      contractEventsRequest,
      loadContractSpec(client, address, contractEventsRequest.then((result) => result.events), "root"),
    ]);

    const badges = buildBadges({ metadata, emittedEventCount: contractEventsResult.events.length });

    return {
      status: "ok",
      address,
      rpcUrl,
      label: metadata?.name,
      badges,
      metadata,
      contractSpec,
      nativeBalance,
      transactions: mergeTransactionHistory(rootTransactionsResult.refs, nativeTokenTransfersResult.events),
      transactionsError:
        rootTransactionsResult.error && nativeTokenTransfersResult.error
          ? rootTransactionsResult.error
          : undefined,
      transactionHistoryPartial: Boolean(rootTransactionsResult.error || nativeTokenTransfersResult.partial),
      nativeTokenTransfers: nativeTokenTransfersResult.events.slice(0, ADDRESS_EVENT_LIMIT).map((entry) => formatAddressEvent(entry, nativeTokenMetadata)),
      nativeTokenTransfersError: nativeTokenTransfersResult.error,
      contractEvents: contractEventsResult.events.map((entry) =>
        formatAddressEvent(entry, toBase58(entry.event.address) === address ? metadata : undefined),
      ),
      contractEventsError: contractEventsResult.error,
    };
  } catch (error) {
    return { status: "unavailable", address, rpcUrl, error: toRpcFailure(error) };
  }
}

// A transaction may emit multiple transfers. Bound the scan even on empty pages.
const MAX_TRANSFER_PAGES = 4;

async function loadNativeTransfers(
  client: ThruputClient,
  account: ReturnType<typeof addressFromBase58>,
  native: ReturnType<typeof addressFromBase58>,
) {
  const events: IdentifiedEvent[] = [];
  if (toBase58(account) === toBase58(native)) return { events, partial: false, error: undefined };
  const filters = [
    transferFilter({ addresses: [native], topics: { from: account } }),
    transferFilter({ addresses: [native], topics: { to: account } }),
  ];
  const transactions = new Set<string>();
  let cursor: string | null = null;
  try {
    for (let i = 0; i < MAX_TRANSFER_PAGES; i++) {
      const page = await client.getEvents({
        filters,
        limit: historyPageLimit(client, "events", ADDRESS_EVENT_LIMIT),
        ...(cursor ? { cursor } : { start: { order: "descending", anchor: { kind: "atEnd" } } }),
      });
      events.push(...page.events);
      for (const event of page.events) transactions.add(toBase58(event.transactionHash));
      cursor = page.nextCursor;
      if (!cursor || transactions.size >= ADDRESS_TX_LIMIT) return { events, partial: false, error: undefined };
    }
    return { events, partial: true, error: undefined };
  } catch (error) {
    return { events, partial: true, error: events.length ? undefined : toRpcFailure(error) };
  }
}

function mergeTransactionHistory(
  rootTransactions: Array<{ transactionHash: Uint8Array; blockHeight: bigint }>,
  nativeTokenTransfers: IdentifiedEvent[],
): AddressTransactionRefView[] {
  const transactions = new Map<string, AddressTransactionRefView>();

  for (const transaction of rootTransactions) {
    const txHash = toBase58(transaction.transactionHash);
    transactions.set(txHash, { txHash, height: transaction.blockHeight.toString() });
  }

  for (const transfer of nativeTokenTransfers) {
    const txHash = toBase58(transfer.transactionHash);
    transactions.set(txHash, { txHash, height: transfer.blockHeight.toString() });
  }

  return Array.from(transactions.values())
    .sort((a, b) => {
      const aHeight = BigInt(a.height);
      const bHeight = BigInt(b.height);
      return aHeight === bHeight ? 0 : aHeight > bHeight ? -1 : 1;
    })
    .slice(0, ADDRESS_TX_LIMIT);
}

function formatAddressEvent(
  entry: IdentifiedEvent,
  metadata?: TokenMetadata,
): AddressEventView {
  const eventContractAddress = toBase58(entry.event.address);

  return {
    txHash: toBase58(entry.transactionHash),
    blockHeight: entry.blockHeight.toString(),
    sequenceNumber: entry.sequenceNumber,
    contractAddress: eventContractAddress,
    contractName: metadata?.name,
    decoded: decodeTokenEvent(entry.event, metadata),
    topics: entry.event.topics.map(toHex0x),
    data: toHex0x(entry.event.data),
  };
}

function buildBadges({
  metadata,
  emittedEventCount,
}: {
  metadata?: TokenMetadata;
  emittedEventCount: number;
}) {
  const badges = new Set<string>();

  if (metadata) badges.add("Token");
  else if (emittedEventCount > 0) badges.add("Contract");
  else badges.add("Address");

  return Array.from(badges);
}
