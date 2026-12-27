import { createHmac } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { Db } from "../db/index";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";
import { isAdmin, stats } from "../lib/admin";
import { createUser } from "../lib/auth";
import { CITIES } from "../lib/commerce/geo";
import { balance } from "../lib/commerce/wallet";
import { confirmTopUp, keys } from "../lib/razorpay";
import { ideasForWeather, indiaNow, weatherFor } from "../lib/weather";

let db: Db;
beforeAll(async () => {
  const local = drizzle(new PGlite(), { schema });
  await migrate(local, { migrationsFolder: "db/migrations" });
  db = local;
  await seed(db);
}, 60_000);
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const person = async () => {
  const [lat, lng] = CITIES.Pune;
  return (await createUser(db, { address: "x", city: "Pune", lat, lng, diet: "veg" })).id;
};

test("ideas follow the weather, the time of day and the season", async () => {
  expect(ideasForWeather(26, 2, 17, 7)).toMatchObject({ sky: "Rainy monsoon evening", ideas: ["Hot and spicy snacks with tea", "A hot soup", "Something spicy and fried under ₹250"] });
  expect(ideasForWeather(35, 0, 13, 5).sky).toBe("Hot summer afternoon");
  expect(ideasForWeather(21, 0, 8, 12)).toMatchObject({ sky: "Cold winter morning" });
  expect(ideasForWeather(21, 0, 8, 12).ideas[0]).toBe("A hot breakfast");
  expect(ideasForWeather(25, 0, 20, 10).sky).toBe("Mild autumn night");
  expect(ideasForWeather(25, 0, 2, 1).sky).toBe("Mild winter late night");
  expect(indiaNow(new Date("2026-12-31T20:00:00Z"))).toEqual({ hour: 1, month: 1 });
  vi.stubGlobal("fetch", async () => { throw new Error("down"); });
  expect(await weatherFor("Pune")).toBeNull();
});

test("only test payment keys switch payments on", () => {
  vi.stubEnv("RAZORPAY_KEY_SECRET", "s");
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_live_abc");
  expect(keys()).toBeUndefined();
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
  expect(keys()).toBeDefined();
});

test("a top-up needs a true signature, its own owner, and counts once", async () => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "secret");
  const me = await person(), other = await person();
  vi.stubGlobal("fetch", async () => Response.json({ id: "order_A1", amount: 50_000, notes: { user: me } }));
  const paid = { razorpay_order_id: "order_A1", razorpay_payment_id: "pay_1", razorpay_signature: createHmac("sha256", "secret").update("order_A1|pay_1").digest("hex") };
  expect(await confirmTopUp(db, me, { ...paid, razorpay_signature: "0".repeat(64) })).toMatchObject({ ok: false });
  expect(await confirmTopUp(db, other, paid)).toMatchObject({ ok: false });
  await confirmTopUp(db, me, paid);
  expect(await confirmTopUp(db, me, paid)).toMatchObject({ ok: true, balance: 500 });
  expect(await balance(db, other)).toBe(0);
});

test("the admin key must be set, long and exact", async () => {
  vi.stubEnv("ADMIN_KEY", "");
  expect(isAdmin("")).toBe(false);
  vi.stubEnv("ADMIN_KEY", "short");
  expect(isAdmin("short")).toBe(false);
  vi.stubEnv("ADMIN_KEY", "a-long-enough-admin-key");
  expect(isAdmin("a-long-enough-admin-keY")).toBe(false);
  expect(isAdmin("a-long-enough-admin-key")).toBe(true);
  expect(await stats(db)).toMatchObject({ orders: 0, sales: 0 });
});
