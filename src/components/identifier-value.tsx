import { CopyButton } from "@/components/copy-button";

export function IdentifierValue({ value, copyLabel }: { value: string; copyLabel: string }) {
  return (
    <div className="flex w-full min-w-0 items-center gap-2">
      <code className="min-w-0 break-all text-sm text-muted-foreground">{value}</code>
      <CopyButton value={value} label={copyLabel} />
    </div>
  );
}
