import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "./index";

await migrate(getDb(), { migrationsFolder: "db/migrations" });
console.log("migrated");
process.exit(0);
