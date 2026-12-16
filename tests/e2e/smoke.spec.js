import { test, expect } from "@playwright/test";

test("TEST CRM yönetici giriş ekranını gösterir", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Salesdesk CRM", { exact: true })).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
  await expect(page.getByText("Giriş yap", { exact: true })).toBeVisible();
});

test("TEST CRM sağlık uç noktası veritabanına erişir", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ ok: true, database: "connected" });
});
