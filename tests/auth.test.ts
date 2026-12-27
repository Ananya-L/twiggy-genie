import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vitest";
import * as schema from "../db/schema";
import { createToken, createUser, findToken, isDuplicate, revokeToken } from "../lib/auth";

test("a revoked token stops working and a repeated email is recognised", async () => {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "db/migrations" });
  const values = { email: "a@example.com", address: "Pune city centre", city: "Pune", lat: 18.52, lng: 73.85, diet: "veg" as const };
  const user = await createUser(db, values);

  const later = new Date(Date.now() + 60_000);
  const [out, kept] = [await createToken(db, user.id, "session", later), await createToken(db, user.id, "mcp", later)];
  await revokeToken(db, out);
  expect(await findToken(db, out)).toBeUndefined();
  expect(await findToken(db, kept)).toBeDefined();

  const error = await createUser(db, { ...values, email: "A@example.com" }).catch((e) => e);
  expect(isDuplicate(error)).toBe(true);
}, 60_000);
