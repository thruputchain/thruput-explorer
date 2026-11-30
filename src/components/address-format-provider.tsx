"use client";

import { createContext, useContext, useState, type PropsWithChildren } from "react";

import { ADDRESS_FORMAT_COOKIE, formatAddress, type AddressFormat } from "@/lib/address-format";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

type AddressFormatContextValue = {
  format: AddressFormat;
  setFormat: (format: AddressFormat) => void;
};

const AddressFormatContext = createContext<AddressFormatContextValue | null>(null);

/** Holds the address display format. The cookie lets the server render the same format on the next request. */
export function AddressFormatProvider({ initialFormat, children }: PropsWithChildren<{ initialFormat: AddressFormat }>) {
  const [format, setFormatState] = useState(initialFormat);

  function setFormat(next: AddressFormat) {
    setFormatState(next);
    document.cookie = `${ADDRESS_FORMAT_COOKIE}=${next}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
  }

  return <AddressFormatContext value={{ format, setFormat }}>{children}</AddressFormatContext>;
}

export function useAddressFormat() {
  const context = useContext(AddressFormatContext);
  if (!context) throw new Error("useAddressFormat must be used inside AddressFormatProvider");
  return context;
}

export function useFormattedAddress(address: string) {
  return formatAddress(address, useAddressFormat().format);
}
