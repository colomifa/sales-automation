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


test("Oturum açılmadan CRM verileri korunur", async ({ request }) => {
  const session = await request.get("/api/auth/session");
  expect(session.status()).toBe(200);
  expect(await session.json()).toMatchObject({ authenticated: false });

  const contacts = await request.get("/api/contacts");
  expect(contacts.status()).toBe(401);
  expect(await contacts.json()).toHaveProperty("error");
});

test("API yanıtlarında güvenlik başlıkları bulunur", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["x-frame-options"]).toBe("DENY");
  expect(response.headers()["cache-control"]).toBe("no-store");
});


test("Oturum olmadan liste ve veri değiştirme uç noktaları engellenir", async ({ request }) => {
  const checks = [
    () => request.post("/api/contacts/import", { data: { records: [] } }),
    () => request.post("/api/sent-emails/preview", { data: { emails: ["test@example.com"] } }),
    () => request.post("/api/sent-emails/import", { data: { emails: ["test@example.com"] } }),
    () => request.get("/api/sent-emails"),
    () => request.get("/api/uploaded-lists")
  ];
  for (const run of checks) {
    const response = await run();
    expect(response.status()).toBe(401);
  }
});
