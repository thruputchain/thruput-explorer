"use client";

import { useRef, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, LogOutIcon, WalletIcon } from "lucide-react";
import { useWalletShortcut } from "@/hooks/use-wallet-shortcut";
import { AddressLink, AddressText } from "@/components/address";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function WalletMenu() {
  const wallet = useWalletShortcut();
  const [choosing, setChoosing] = useState(false);
  const connectButton = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex max-w-full flex-col items-end gap-2">
      {wallet.address ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" aria-label="Wallet menu">
              <WalletIcon data-icon="inline-start" />
              <AddressText address={wallet.address} short />
              <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem asChild><AddressLink address={wallet.address}><WalletIcon />View wallet</AddressLink></DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void wallet.disconnect()}><LogOutIcon />Disconnect</DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        // With several wallets installed, ask which one to use.
        <Button ref={connectButton} variant="outline" disabled={wallet.busy || wallet.providers.length === 0} onClick={() => wallet.providers.length > 1 ? setChoosing(true) : void wallet.connect(wallet.providers[0])}>
          <WalletIcon data-icon="inline-start" />{wallet.busy ? "Please wait…" : "Connect wallet"}
        </Button>
      )}
      <Dialog open={choosing} onOpenChange={setChoosing}>
        {/* The dialog has no trigger, so return focus to the button that opened it. */}
        <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); connectButton.current?.focus(); }}>
          <DialogHeader>
            <DialogTitle>Connect a wallet</DialogTitle>
            <DialogDescription>Choose the wallet to use with the explorer.</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2">
            {wallet.providers.map((provider) => (
              <li key={provider.info.id}>
                <Button variant="outline" className="w-full justify-between" onClick={() => { setChoosing(false); void wallet.connect(provider); }}>
                  {provider.info.name}<ChevronRightIcon data-icon="inline-end" />
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
      {wallet.error ? <Alert className="max-w-sm"><AlertDescription>{wallet.error}</AlertDescription></Alert> : null}
    </div>
  );
}
