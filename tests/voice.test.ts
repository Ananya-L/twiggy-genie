import { expect, test } from "vitest";
import { pickVoice } from "../app/_ui/voice";

const voices = [{ name: "Microsoft David", lang: "en-US" }, { name: "Microsoft Heera", lang: "en-IN" }, { name: "Google हिन्दी", lang: "hi-IN" }];

test("Hinglish gets the Hindi voice, English the Indian English one, never the American", () => {
  expect(pickVoice(voices, "Aapka order ready hai")?.lang).toBe("hi-IN");
  expect(pickVoice(voices, "Your order is ready")?.lang).toBe("en-IN");
  expect(pickVoice(voices.slice(0, 2), "Aapka order ready hai")?.lang).toBe("en-IN");
  expect(pickVoice([voices[0]], "hello")).toBeUndefined();
});
