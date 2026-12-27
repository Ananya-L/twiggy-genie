import { toolData } from "@/lib/genie/gate";
import { openMcp } from "@/lib/genie/mcp";
import { bearer } from "@/lib/auth";
import { error } from "@/lib/http";
import { sessionToken } from "@/lib/session";

export const dynamic = "force-dynamic";

// The cart panel reads through the same MCP tool the agent uses.
export async function GET(request: Request) {
  const token = bearer(request) ?? sessionToken(request);
  if (!token) return error(401, "Sign in first.");
  try {
    const mcp = await openMcp(token);
    const tools = await mcp.tools();
    const output = await tools.view_cart.execute!({}, { toolCallId: "cart", messages: [], context: {} });
    await mcp.close();
    return Response.json(toolData(output));
  } catch (cause) {
    console.error(cause);
    return error(502, "Could not load the cart.");
  }
}
