import { anthropic } from "@ai-sdk/anthropic";
import {
  convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, isStepCount,
  streamText, toUIMessageStream, type ToolSet, type UIMessage,
} from "ai";
import { getDb } from "@/db";
import { bearer, findToken, withinLimit } from "@/lib/auth";
import { getUser, rememberChat } from "@/lib/commerce/cart";
import { dropPreview, usualOrder } from "@/lib/commerce/orders";
import { statedAllergens } from "@/lib/commerce/safety";
import { isPlainNo, looksHinglish, pendingConfirmation, placedReply, textOf, toolData } from "@/lib/genie/gate";
import { statedLimit } from "@/lib/genie/limit";
import { openMcp } from "@/lib/genie/mcp";
import { instructions } from "@/lib/genie/prompt";
import { error } from "@/lib/http";
import { sessionToken } from "@/lib/session";

export const maxDuration = 60;

// The history comes from the browser: keep only user text and assistant text and tool parts.
function cleanHistory(input: unknown): UIMessage[] | undefined {
  if (!Array.isArray(input) || !input.length) return undefined;
  const messages: UIMessage[] = [];
  for (const m of input.slice(-30)) {
    if ((m?.role !== "user" && m?.role !== "assistant") || !Array.isArray(m.parts)) return undefined;
    const parts = m.parts.filter((p: { type?: unknown }) =>
      typeof p?.type === "string" &&
      (p.type === "text" || (m.role === "assistant" && (p.type === "dynamic-tool" || p.type === "step-start" || p.type.startsWith("tool-")))));
    if (m.role === "user" && textOf({ ...m, parts }).length > 1000) return undefined;
    messages.push({ id: String(m.id), role: m.role, parts });
  }
  const start = messages.findIndex((m) => m.role === "user");
  return messages.at(-1)?.role === "user" ? messages.slice(start) : undefined;
}

export async function POST(request: Request) {
  const db = getDb();
  // The web app sends its cookie; the eval script sends a bearer token.
  const token = bearer(request) ?? sessionToken(request);
  const found = await findToken(db, token);
  if (!token || !found) return error(401, "Sign in first.");

  const raw = await request.text();
  if (raw.length > 1_000_000) return error(413, "This chat is too long. Start a new one.");
  let body: { messages?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return error(400, "Invalid JSON.");
  }
  const messages = cleanHistory(body.messages);
  if (!messages) return error(400, "Send a chat history that ends with a short user message.");

  // Separate daily pools, so public test tokens cannot use up the website's share.
  const pool = found.kind === "eval" ? "eval" : "web";
  const allowed = (await withinLimit(db, `chat:user:${found.userId}`, 100, 86_400)) &&
    (await withinLimit(db, `chat:${pool}`, pool === "eval" ? 1500 : 800, 86_400));
  if (!allowed) return error(429, "Daily chat limit reached. Try again tomorrow.");

  // Saved by code before the model runs, so search, add, preview and place all apply it.
  const text = textOf(messages.at(-1));
  const said = { allergens: statedAllergens(text), maxTotal: statedLimit(text) };
  if (said.allergens.length || said.maxTotal) await rememberChat(db, found.userId, said);
  if (isPlainNo(text)) await dropPreview(db, found.userId);

  const mcp = await openMcp(token);

  const confirmationId = pendingConfirmation(messages);
  if (confirmationId) {
    // No model here: code places exactly the order that was previewed.
    const tools = await mcp.tools();
    const input = { confirmation_id: confirmationId };
    const output = await tools.place_order.execute!(input, { toolCallId: crypto.randomUUID(), messages: [], context: {} });
    await mcp.close();
    const toolCallId = `place_${crypto.randomUUID()}`;
    const reply = placedReply(toolData(output), looksHinglish(messages));
    return createUIMessageStreamResponse({
      stream: createUIMessageStream({
        execute: ({ writer }) => {
          writer.write({ type: "start" });
          writer.write({ type: "start-step" });
          writer.write({ type: "tool-input-available", toolCallId, toolName: "place_order", input, dynamic: true });
          writer.write({ type: "tool-output-available", toolCallId, output, dynamic: true });
          writer.write({ type: "finish-step" });
          writer.write({ type: "start-step" });
          writer.write({ type: "text-start", id: "reply" });
          writer.write({ type: "text-delta", id: "reply", delta: reply });
          writer.write({ type: "text-end", id: "reply" });
          writer.write({ type: "finish-step" });
          writer.write({ type: "finish" });
        },
      }),
    });
  }

  const [user, usual] = await Promise.all([getUser(db, found.userId), usualOrder(db, found.userId)]);
  const { place_order: _placedByCodeOnly, ...tools } = await mcp.tools();
  const result = streamText({
    model: anthropic(process.env.LLM_MODEL || "claude-haiku-5-5"),
    instructions: {
      role: "system",
      content: instructions(user, usual),
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    },
    messages: await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true }),
    tools: tools as ToolSet,
    stopWhen: isStepCount(8),
    providerOptions: { anthropic: { effort: process.env.LLM_EFFORT || "low" } },
    onFinish: () => mcp.close(),
    onError: ({ error: cause }) => console.error(cause),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      messageMetadata: ({ part }) => (part.type === "finish" ? { usage: part.totalUsage } : undefined),
      onError: () => "Genie could not answer just now. Your cart is safe. Please try again.",
    }),
  });
}
