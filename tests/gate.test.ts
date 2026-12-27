import type { UIMessage } from "ai";
import { expect, test } from "vitest";
import { isPlainYes, pendingConfirmation, placedReply } from "../lib/genie/gate";

const say = (text: string): UIMessage => ({ id: text, role: "user", parts: [{ type: "text", text }] });
const reply = (toolName: string, data: object): UIMessage => ({
  id: "a", role: "assistant",
  parts: [{ type: "dynamic-tool", toolName, toolCallId: "1", state: "output-available", input: {}, output: { structuredContent: data } }],
});
const preview = reply("preview_order", { ok: true, confirmation_id: "c1" });

test("only a plain yes counts", () => {
  for (const yes of ["yes", "Yes!", "yes please", "confirm", "place it", "haan", "haan ji", "haan kar do", "हाँ"]) expect(isPlainYes(yes)).toBe(true);
  for (const no of ["no", "yes but make it two", "yes, no onions", "maybe", "ok", "not yet", "don't place it", "yesterday"]) expect(isPlainYes(no)).toBe(false);
});

test("a yes counts only right after a preview", () => {
  expect(pendingConfirmation([say("biryani"), preview, say("yes")])).toBe("c1");
  expect(pendingConfirmation([say("yes")])).toBeUndefined();
  expect(pendingConfirmation([preview, say("make it two")])).toBeUndefined();
  // An old preview followed by another question must not be revived.
  const question: UIMessage = { id: "q", role: "assistant", parts: [{ type: "text", text: "Want dessert too?" }] };
  expect(pendingConfirmation([preview, say("what about dessert"), question, say("yes")])).toBeUndefined();
  expect(pendingConfirmation([reply("preview_order", { ok: false, confirmation_id: "c1" }), say("yes")])).toBeUndefined();
  expect(pendingConfirmation([reply("place_order", { status: "needs_second_confirmation", confirmation_id: "c2" }), say("yes")])).toBe("c2");
  expect(pendingConfirmation([reply("place_order", { status: "placed", confirmation_id: null }), say("yes")])).toBeUndefined();
});

test("the reply never claims an order that was not placed", () => {
  expect(placedReply({ status: "needs_second_confirmation", total: 3000, reasons: ["over_2000"] }, false)).toMatch(/Not ordered yet/);
  expect(placedReply({ ok: false, message: "That confirmation expired." }, false)).toMatch(/could not place/);
});
