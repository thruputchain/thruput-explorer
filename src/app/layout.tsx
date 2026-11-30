import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "./globals.css";
import { AddressFormatProvider } from "@/components/address-format-provider";
import { AppHeader } from "@/components/app-header";
import { ADDRESS_FORMAT_COOKIE, parseAddressFormat } from "@/lib/address-format";

export const metadata: Metadata = {
  title: "Thruput Explorer",
  description: "Explore transactions, addresses, and token transfers on Thruput.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
    { media: "(prefers-color-scheme: light)", color: "#f5f5f0" },
  ],
  colorScheme: "light dark",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const addressFormat = parseAddressFormat((await cookies()).get(ADDRESS_FORMAT_COOKIE)?.value);

  return (
    <html lang="en">
      <body className="flex min-h-svh flex-col">
        <AddressFormatProvider initialFormat={addressFormat}>
          <AppHeader />
          {children}
        </AddressFormatProvider>
      </body>
    </html>
  );
}
