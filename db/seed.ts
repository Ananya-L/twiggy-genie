import { getDb } from "./index";
import { seed } from "./seed-data";

await seed(getDb());
console.log("seeded");
process.exit(0);
