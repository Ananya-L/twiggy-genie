import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import * as schema from "./schema";

// Both node-postgres (app) and PGlite (tests) fit this type.
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

let db: ReturnType<typeof connect> | undefined;

function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return drizzle(new Pool({ connectionString: url, max: 3, connectionTimeoutMillis: 10_000 }), { schema });
}

export const getDb = () => (db ??= connect());
