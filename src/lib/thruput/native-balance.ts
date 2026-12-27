import { addressFromBase58, formatUnits, type ThruputClient } from "@thruputchain/client";
import { NATIVE_DECIMALS } from "./client";

export type NativeBalanceView = {
  rawBalance: string;
  amount: string;
  symbol: "native tokens";
  height: string;
};

export async function getNativeBalance(client: ThruputClient, address: string): Promise<NativeBalanceView | undefined> {
  try {
    const balance = await client.getBalance({ address: addressFromBase58(address) });
    const rawBalance = balance.rawBalance.toString();

    return {
      rawBalance,
      amount: formatUnits(balance.rawBalance, NATIVE_DECIMALS),
      symbol: "native tokens",
      height: balance.stateBlockHeight.toString(),
    };
  } catch {
    return undefined;
  }
}
