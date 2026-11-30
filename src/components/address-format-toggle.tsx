"use client";

import { useAddressFormat } from "@/components/address-format-provider";
import { Button } from "@/components/ui/button";
import type { AddressFormat } from "@/lib/address-format";

const OPTIONS: Array<{ value: AddressFormat; label: string }> = [
  { value: "base58", label: "Base58" },
  { value: "strkey", label: "StrKey" },
];

export function AddressFormatToggle() {
  const { format, setFormat } = useAddressFormat();
  return (
    <div role="group" aria-label="Address format" className="inline-flex items-center gap-0.5 rounded-md border bg-muted p-0.5">
      {OPTIONS.map((option) => (
        <Button
          key={option.value}
          type="button"
          size="sm"
          variant={format === option.value ? "secondary" : "ghost"}
          aria-pressed={format === option.value}
          className="h-7.5"
          onClick={() => setFormat(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}
