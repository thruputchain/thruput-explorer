import { expect, test, type Page } from "@playwright/test";
import { Ed25519Signer, toBase58 } from "@thruputchain/client";
import { createPubkeyAccount } from "@thruputchain/client/wallet";
import { identifier } from "../../src/lib/thruput/test-fixtures";

const signer = Ed25519Signer.fromSeed(new Uint8Array(32).fill(1));
const account = { address: toBase58(createPubkeyAccount({ signer, nonce: 7n }).address), publicKey: toBase58(signer.publicKey.ed25519), nonce: "7" };

async function installWallet(page: Page, reject = false, info = { id: "test-wallet", name: "Test Wallet" }) {
  await page.addInitScript(({ account, reject, networkHash, info }) => {
    let listener: ((session: unknown) => void) | undefined;
    const session = { networkHash, accounts: [account] };
    const provider = {
      info: { ...info, version: "2.0.0" },
      async request({ method }: { method: string }) {
        if (method === "connect") {
          if (reject) throw { code: 4001, message: "Request rejected" };
          document.documentElement.dataset.connectedWallet = info.id;
          listener?.(session);
          return session;
        }
        if (method === "disconnect") { listener?.({ ...session, accounts: [] }); return null; }
        throw new Error(`Unexpected wallet method: ${method}`);
      },
      on(_event: string, callback: (session: unknown) => void) {
        listener = callback;
        return () => { listener = undefined; };
      },
    };
    window.addEventListener("test:wallet-disconnect", () => listener?.({ ...session, accounts: [] }));
    window.addEventListener("thruput:requestProvider", () => window.dispatchEvent(new CustomEvent("thruput:announceProvider", { detail: provider })));
  }, { account, reject, networkHash: identifier(0xab), info });
}

for (const width of [320, 1280]) {
  test(`wallet shortcut and disconnect at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installWallet(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
    await page.getByRole("button", { name: "Wallet menu" }).click();
    await page.getByRole("menuitem", { name: "View wallet" }).click();
    await expect(page).toHaveURL(`/address/${account.address}`);
    await page.getByRole("button", { name: "Wallet menu" }).click();
    await page.getByRole("menuitem", { name: "Disconnect", exact: true }).click();
    await expect(page.getByRole("button", { name: "Connect wallet", exact: true })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("several wallets open a dialog to choose one", async ({ page }) => {
  await installWallet(page);
  await installWallet(page, false, { id: "other-wallet", name: "Other Wallet" });
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Connect a wallet" });
  await expect(dialog.getByRole("button", { name: "Test Wallet" })).toBeVisible();
  await dialog.getByRole("button", { name: "Other Wallet" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Wallet menu" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-connected-wallet", "other-wallet");
});

test("cancelling the wallet dialog returns focus to Connect wallet", async ({ page }) => {
  await installWallet(page);
  await installWallet(page, false, { id: "other-wallet", name: "Other Wallet" });
  await page.goto("/");
  const connect = page.getByRole("button", { name: "Connect wallet", exact: true });
  await connect.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Connect a wallet" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(connect).toBeFocused();
});

test("the wallet dialog scrolls on a short screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 320 });
  for (let index = 1; index <= 6; index++) await installWallet(page, false, { id: `wallet-${index}`, name: `Wallet ${index}` });
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Connect a wallet" });
  const box = await dialog.boundingBox();
  expect(box && box.y >= 0 && box.y + box.height <= 320).toBe(true);
  await dialog.getByRole("button", { name: "Wallet 6" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-connected-wallet", "wallet-6");
});

test("wallet-side revocation clears the shortcut", async ({ page }) => {
  await installWallet(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  await expect(page.getByRole("button", { name: "Wallet menu" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("test:wallet-disconnect")));
  await expect(page.getByRole("button", { name: "Connect wallet", exact: true })).toBeEnabled();
});

test("missing wallets disable connection and rejected wallets allow retry", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Connect wallet", exact: true })).toBeDisabled();
  await expect(page.getByRole("alert").filter({ hasText: "No Thruput wallet found" })).toHaveCount(0);
  await installWallet(page, true);
  await page.reload();
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not connect" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect wallet", exact: true })).toBeEnabled();
});
