import { IdentifierValue } from "@/components/identifier-value";
import { PageHeader } from "@/components/page-header";
import type { TransactionPageData } from "@/lib/thruput/types";

export function TransactionHeader({ data }: { data: TransactionPageData }) {
  return (
    <PageHeader title="Transaction" identifier={<IdentifierValue value={data.hash} copyLabel="Copy transaction hash" />} />
  );
}
