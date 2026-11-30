import { expect, test } from "@playwright/test";
import { addressFromBase58, addressToStrkey } from "@thruputchain/client";
import { identifier } from "../../src/lib/thruput/test-fixtures";

const txHash = identifier(0xab);
const recipient = identifier(0x22);
const recipientStrkey = addressToStrkey(addressFromBase58(recipient));

test("the header toggle switches addresses to StrKey and keeps the choice", async ({ page }) => {
  await page.goto(`/tx/${txHash}`);
  const format = page.getByRole("group", { name: "Address format" });
  const strkey = format.getByRole("button", { name: "StrKey", exact: true });
  const events = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Events", exact: true }) });

  await expect(format.getByRole("button", { name: "Base58", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(events.locator(`a[href="/address/${recipient}"]`)).toHaveAttribute("title", recipient);

  await strkey.click();
  await expect(strkey).toHaveAttribute("aria-pressed", "true");
  const link = events.locator(`a[href="/address/${recipientStrkey}"]`);
  await expect(link).toHaveAttribute("title", recipientStrkey);

  await page.reload();
  await expect(strkey).toHaveAttribute("aria-pressed", "true");
  await link.click();
  await expect(page).toHaveURL(`/address/${recipientStrkey}`);
  await expect(page.locator("main code").getByText(recipientStrkey, { exact: true })).toBeVisible();
  await expect(page.getByText("2.5 native tokens", { exact: true })).toBeVisible();
});

test("search accepts a StrKey address", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox").fill(recipientStrkey);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(`/address/${recipientStrkey}`);
  await expect(page.getByText("2.5 native tokens", { exact: true })).toBeVisible();
  // Base58 remains the display format until the user selects StrKey.
  await expect(page.getByText(recipient, { exact: true }).first()).toBeVisible();
});
