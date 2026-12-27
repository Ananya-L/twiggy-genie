import { createMCPClient } from "@ai-sdk/mcp";

/** Genie uses the same /mcp as any outside client. The URL is fixed by config, never taken from the request. */
export function openMcp(token: string) {
  const base = process.env.APP_URL ?? "http://localhost:3000";
  return createMCPClient({
    transport: { type: "http", url: `${base.replace(/\/$/, "")}/mcp`, headers: { Authorization: `Bearer ${token}` } },
  });
}
