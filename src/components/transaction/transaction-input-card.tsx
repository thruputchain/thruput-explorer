import { AddressLink } from "@/components/address";
import { SpecValues } from "@/components/spec-values";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldRow } from "./field-row";
import type { MintView } from "@/lib/thruput/transaction-input";
import type { LoadedTransactionPage } from "@/lib/thruput/transactions";

export async function TransactionInputCard({
  data,
}: {
  data: LoadedTransactionPage;
}) {
  if (!data.loadInput) return null;
  const input = await data.loadInput();
  if (input.status === "unavailable")
    return (
      <Card>
        <CardHeader>
          <CardTitle>Transaction input</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">{input.reason}</p>
        </CardContent>
      </Card>
    );
  const wrapped = input.requested.length > 0;
  const calls =
    wrapped && !input.root.deployment
      ? input.requested
      : [input.root, ...input.requested];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {input.root.deployment
            ? "Contract deployment"
            : wrapped
              ? "Requested call"
              : "Root invocation"}
          {!input.root.deployment && calls.length > 1 ? "s" : ""}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-6">
        {input.mints.length > 0 ? <MintedTokens mints={input.mints} /> : null}
        {calls.map((call, index) => (
          <section
            key={index}
            aria-label={
              call.deployment
                ? "Deployment summary"
                : wrapped
                  ? "Requested call"
                  : "Root invocation"
            }
            className="flex min-w-0 flex-col gap-4"
          >
            <div className="flex min-w-0 flex-col gap-1">
              {wrapped && !input.root.deployment ? (
                <p className="font-mono text-xs uppercase text-muted-foreground">
                  Call {index + 1}
                </p>
              ) : null}
              <h3 className="font-mono text-lg font-medium wrap-anywhere">
                {call.displayMethod ?? "Unknown method"}
              </h3>
            </div>
            <p className="text-muted-foreground wrap-anywhere">
              {call.metadata}
            </p>
            {wrapped ? (
              <p className="text-muted-foreground">
                Requested by the input; this does not prove execution or a child
                outcome.
              </p>
            ) : null}
            {!call.deployment && call.arguments ? (
              <SpecValues values={call.arguments} />
            ) : null}
            <dl>
              <FieldRow label={call.deployment ? "Wallet" : "Contract"}>
                <AddressLink address={call.target} className="break-all hover:underline underline-offset-4" />
              </FieldRow>
              {wrapped && !input.root.deployment ? (
                <FieldRow label="Wallet">
                  <AddressLink address={input.root.target} className="break-all hover:underline underline-offset-4" />
                </FieldRow>
              ) : null}
              {call.tokens ? (
                <FieldRow label="Auth tokens">
                  <ul>
                    {call.tokens.map((token, tokenIndex) => (
                      <li key={tokenIndex}>{token}</li>
                    ))}
                  </ul>
                </FieldRow>
              ) : null}
              {call.deployment ? (
                <>
                  <FieldRow label="Contract hash">
                    {call.deployment.hash}
                  </FieldRow>
                  <FieldRow label="Funding">{call.deployment.funding}</FieldRow>
                  <FieldRow label="Initializer">
                    {call.deployment.initializer}
                  </FieldRow>
                </>
              ) : null}
            </dl>
          </section>
        ))}
        {input.omitted ? (
          <p className="text-muted-foreground">
            {input.omitted} additional requests are not previewed. Full input is
            in Technical details.
          </p>
        ) : null}
        {input.truncated ? (
          <p className="text-muted-foreground">
            Decoded preview shortened to the page display limit. Raw input is in
            Technical details.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function MintedTokens({ mints }: { mints: MintView[] }) {
  return (
    <section
      aria-label="Minted auth tokens"
      className="flex min-w-0 flex-col gap-4"
    >
      <h3 className="text-lg font-medium">Minted auth tokens</h3>
      <p className="text-muted-foreground">
        Requested by the input; this does not prove that a call used a token.
      </p>
      {mints.map((mint, index) => (
        <div key={index} className="flex min-w-0 flex-col gap-2">
          <h4 className="font-mono text-sm font-medium">Mint {index + 1}</h4>
          {mint.status === "unreadable" ? (
            <dl>
              <FieldRow label="Unreadable bytes">{mint.bytes}</FieldRow>
            </dl>
          ) : (
            <ul className="flex min-w-0 flex-col gap-1">
              {mint.nodes.map((node, nodeIndex) => (
                <li
                  key={nodeIndex}
                  className="min-w-0 border-l pl-3 font-mono text-sm wrap-anywhere"
                  // Cap the indent: a malformed request can nest deeper than the network allows.
                  style={{ marginLeft: `${Math.min(node.depth, 6)}rem` }}
                >
                  <span className="sr-only">
                    {node.depth === 0 ? "Root grant, " : `Child grant at depth ${node.depth}, `}
                    consumer{" "}
                  </span>
                  <AddressLink
                    address={node.consumer}
                    className="break-all hover:underline underline-offset-4"
                  />
                  <span className="block text-muted-foreground">
                    Payload {node.payload}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}

