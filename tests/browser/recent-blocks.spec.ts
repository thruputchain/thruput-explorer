import { expect, test } from "@playwright/test";
import { identifier } from "../../src/lib/thruput/test-fixtures";

for (const width of [320, 1280]) {
  test(`home shows both activity cards without overflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const blocks = page.getByRole("region", {
      name: "Recent blocks",
      exact: true,
    });
    await expect(blocks.getByRole("listitem")).toHaveCount(3);
    await expect(
      blocks.getByRole("link", { name: "42", exact: true }),
    ).toHaveAttribute("href", "/block/42");
    await expect(
      blocks.getByRole("link", { name: "40", exact: true }),
    ).toHaveAttribute("href", "/block/40");
    await expect(blocks.getByRole("link", { name: "2 transactions →", exact: true })).toHaveAttribute("href", "/block/42/transactions");
    const transactions = page.getByRole("region", { name: "Recent transactions", exact: true });
    await expect(transactions.getByRole("listitem")).toHaveCount(2);
    await expect(transactions.getByText("Transfer", { exact: true }).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const blocksBox = await blocks.boundingBox();
    const transactionsBox = await transactions.boundingBox();
    if (width === 1280) {
      expect(blocksBox?.y).toBe(transactionsBox?.y);
      const blockRows = await blocks.getByRole("listitem").evaluateAll((rows) => rows.map((row) => ({ top: row.getBoundingClientRect().top, height: row.getBoundingClientRect().height })));
      const transactionRows = await transactions.getByRole("listitem").evaluateAll((rows) => rows.map((row) => ({ top: row.getBoundingClientRect().top, height: row.getBoundingClientRect().height })));
      expect(blockRows.slice(0, transactionRows.length)).toEqual(transactionRows);
    }
    else expect(transactionsBox!.y).toBeGreaterThan(blocksBox!.y);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await blocks.getByRole("link", { name: "42", exact: true }).click();
    await expect(page).toHaveURL("/block/42");
  });
}

test("address activity and transaction heights link to their blocks", async ({
  page,
}) => {
  await page.goto(`/address/${identifier(0x22)}`);
  await expect(
    page.getByRole("tabpanel").getByRole("link", { name: "Block 42", exact: true }),
  ).toHaveAttribute("href", "/block/42");
  await page.getByRole("tab", { name: "Token Transfers", exact: true }).click();
  await expect(
    page.getByRole("tabpanel").getByRole("link", { name: "42", exact: true }),
  ).toHaveAttribute("href", "/block/42");
  await page.goto(`/tx/${identifier(0xa3)}`);
  await expect(
    page.getByRole("link", { name: "41", exact: true }),
  ).toHaveAttribute("href", "/block/41");
  await expect(page.getByText("Chain tip", { exact: true })).toHaveCount(0);
});

for (const title of ["Recent blocks", "Recent transactions"]) {
  test(`${title} refresh button fetches the latest activity`, async ({ page }) => {
    await page.goto("/");
    const card = page.getByRole("region", { name: title, exact: true });
    await expect(card.getByRole("listitem").first()).toBeVisible();
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let refreshed = false;
    // Hold the refresh response so the test can see the busy state.
    await page.route((url) => url.pathname === "/", async (route) => {
      const headers = route.request().headers();
      if (headers.rsc === "1" && headers["next-router-prefetch"] === undefined) {
        refreshed = true;
        await held;
      }
      await route.continue();
    });
    const button = card.getByRole("button", { name: `Refresh ${title.toLowerCase()}`, exact: true });
    await button.click();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("aria-busy", "true");
    expect(refreshed).toBe(true);
    release();
    await expect(button).toBeEnabled();
    await expect(button).toHaveAttribute("aria-busy", "false");
    await expect(card.getByRole("listitem").first()).toBeVisible();
  });
}
