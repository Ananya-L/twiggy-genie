// The yes-gate. An order is placed only when code sees a plain yes right after a preview.
import type { UIMessage } from "ai";

const LEAD = "yes|yeah|yep|yup|confirm order|confirm the order|confirm|confirmed|go ahead|place it|place order|place the order|order it|haan|haa|han ji|haan ji|ji haan|kar do|order kar do|हाँ|हां";
const TAIL = "please|confirm order|confirm the order|confirm|and place it|go ahead|place it|place the order|place order|order it|kar do|order kar do|ji|bhai";
const PLAIN_YES = new RegExp(`^(${LEAD})( (${TAIL}))*$`);

/** "yes" passes. "yes but make it two" does not. */
export const isPlainYes = (text: string) =>
  PLAIN_YES.test(text.toLowerCase().replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim());

const PLAIN_NO = /^(no|nope|nahi|nahin|mat karo|cancel|stop|dont order|do not order|no thanks)( (thanks|please|bhai|order|it|that))*$/;

/** A bare refusal. "no, make it two" is a change, not a refusal. */
export const isPlainNo = (text: string) =>
  PLAIN_NO.test(text.toLowerCase().replace(/['\u2019]/g, "").replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim());

export const textOf = (message: UIMessage | undefined) =>
  message?.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" ") ?? "";

/** MCP results arrive as {structuredContent} or as JSON text. */
export function toolData(output: unknown): Record<string, unknown> | undefined {
  const result = output as { structuredContent?: Record<string, unknown>; content?: { text?: string }[] } | undefined;
  if (result?.structuredContent) return result.structuredContent;
  try {
    return JSON.parse(result?.content?.[0]?.text ?? "");
  } catch {
    return undefined;
  }
}

export function toolNameOf(part: UIMessage["parts"][number]): string | undefined {
  if (part.type === "dynamic-tool") return part.toolName;
  return part.type.startsWith("tool-") ? part.type.slice(5) : undefined;
}

/** The confirmation the user is answering: only from the assistant message directly before their reply. */
export function pendingConfirmation(messages: UIMessage[]): string | undefined {
  const [before, last] = messages.slice(-2);
  if (before?.role !== "assistant" || last?.role !== "user" || !isPlainYes(textOf(last))) return undefined;
  for (const part of [...before.parts].reverse()) {
    const name = toolNameOf(part);
    if (name !== "preview_order" && name !== "place_order") continue;
    const data = toolData((part as { output?: unknown }).output);
    const waiting = name === "preview_order" ? data?.ok === true : data?.status === "needs_second_confirmation";
    return waiting && typeof data?.confirmation_id === "string" ? data.confirmation_id : undefined;
  }
  return undefined;
}

/** What Genie says after placing, written by code so it cannot claim an order that did not happen. */
export function placedReply(data: Record<string, unknown> | undefined, hinglish: boolean): string {
  if (data?.status === "placed") {
    return hinglish
      ? `Order ho gaya! Total ₹${data.total}. Order id: ${data.order_id}`
      : `Your order is placed. Total ₹${data.total}. Order id: ${data.order_id}`;
  }
  if (data?.status === "needs_second_confirmation") {
    const why = (data.reasons as string[]).map((r) => (r === "over_2000" ? "over ₹2,000" : "over your budget")).join(" and ");
    return hinglish
      ? `Abhi order nahi hua. Total ₹${data.total} hai, jo ${why} hai. Pakka karna hai to phir se "yes" bolo.`
      : `Not ordered yet. The total is ₹${data.total}, which is ${why}. Say "yes" again to confirm.`;
  }
  return `I could not place the order. ${typeof data?.message === "string" ? data.message : "Please try again."}`;
}

export const looksHinglish = (messages: UIMessage[]) =>
  /\b(haan|haa|kar|chahiye|mujhe|karo|khana|nahi|bhai|wala|mangwa)\b|[ऀ-ॿ]/i.test(
    messages.filter((m) => m.role === "user").map(textOf).join(" "),
  );
