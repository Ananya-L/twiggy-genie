// Clicks through a running app in the installed Chrome. No browser is downloaded and no model is called.
// Run: npm run test:browser -- https://your-app
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
const crashes: string[] = [];
page.on("pageerror", (error) => crashes.push(error.message));
const see = (text: string | RegExp) => page.getByText(text).first().waitFor({ timeout: 20_000 });
const press = (name: string | RegExp) => page.getByRole("button", { name }).first().click();

try {
  await page.goto(base);
  await see("Try without signing up");
  await press("Try now");
  await see("What are you hungry for?");

  // Menu: add a dish, review and place it without the model.
  await page.getByRole("tab", { name: "Menu" }).click();
  await page.locator("button.place").first().click();
  await page.locator("button:enabled", { hasText: /^Add$/ }).first().click();
  await page.getByRole("tab", { name: "Chat" }).click();
  await press("Review order");
  await see("Deliver to");
  await press(/^Place order/);
  await see(/Order placed|Track it/);

  await page.getByRole("tab", { name: "Orders" }).click();
  await page.getByRole("link", { name: "Receipt" }).first().click();
  await see(/Placed|Accepted/);

  await page.goto(`${base}/activity`);
  await see("Order placed");
  await page.goto(`${base}/addresses`);
  await page.getByLabel("Name for this address").fill("Office");
  await page.getByLabel("Address", { exact: true }).fill("12 Test Street");
  await press("Save address");
  await see("12 Test Street");

  for (const path of ["/safety", "/connect", "/group", "/wallet", "/admin"]) {
    await page.goto(base + path);
    await page.locator("h1").first().waitFor();
  }
  assert.deepEqual(crashes, []);
  console.log(`browser checks passed against ${base}`);
} finally {
  await browser.close();
}
