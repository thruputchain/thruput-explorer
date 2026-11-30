"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { useFormattedAddress } from "@/components/address-format-provider";
import { IdentifierValue } from "@/components/identifier-value";
import { shortenIdentifier } from "@/lib/format";

type AddressLinkProps = Omit<ComponentProps<typeof Link>, "href"> & {
  /** Canonical base58 address. */
  address: string;
  short?: boolean;
};

/** Links to an address page. The link and default text use the selected address format. */
export function AddressLink({ address, short = false, children, ...props }: AddressLinkProps) {
  const value = useFormattedAddress(address);
  return (
    <Link title={short ? value : undefined} {...props} href={`/address/${value}`}>
      {children ?? (short ? shortenIdentifier(value) : value)}
    </Link>
  );
}

export function AddressText({ address, short = false }: { address: string; short?: boolean }) {
  const value = useFormattedAddress(address);
  return short ? shortenIdentifier(value) : value;
}

export function AddressValue({ address }: { address: string }) {
  return <IdentifierValue value={useFormattedAddress(address)} copyLabel="Copy address" />;
}
