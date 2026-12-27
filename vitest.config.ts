import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Lets tests import route handlers, which use the "@/" paths.
export default defineConfig({ resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)).replace(/[\\/]$/, "") } } });
