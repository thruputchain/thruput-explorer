import { addressFromBase58, addressToStrkey } from "@thruputchain/client";

export type AddressFormat = "base58" | "strkey";

export const ADDRESS_FORMAT_COOKIE = "address-format";
export const DEFAULT_ADDRESS_FORMAT: AddressFormat = "base58";

export function parseAddressFormat(value: string | undefined): AddressFormat {
  return value === "strkey" ? "strkey" : DEFAULT_ADDRESS_FORMAT;
}

/** Render a canonical base58 address in the selected format. */
export function formatAddress(address: string, format: AddressFormat): string {
  return format === "strkey" ? addressToStrkey(addressFromBase58(address)) : address;
}
