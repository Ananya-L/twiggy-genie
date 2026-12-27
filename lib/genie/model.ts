// The chat model, with a second one to fall back on when the first cannot be reached.
import { anthropic } from "@ai-sdk/anthropic";
import { wrapLanguageModel } from "ai";

export function chatModel(
  primary = anthropic(process.env.LLM_MODEL || "claude-haiku-5-5"),
  backup = anthropic(process.env.LLM_FALLBACK_MODEL || "claude-sonnet-5-6"),
) {
  return wrapLanguageModel({
    model: primary,
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream, params }) => {
        try {
          return await doStream();
        } catch (error) {
          console.error("primary model failed, using the backup", error);
          return backup.doStream(params);
        }
      },
    },
  });
}
