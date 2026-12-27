// What the code reads in a chat message, sentence by sentence. Each row is something a person might type.
import { expect, test } from "vitest";
import phrases from "../evals/phrases.json";
import { statedAllergens } from "../lib/commerce/safety";

test.each(phrases as [string, string][])("%s -> %s", (said, tags) => {
  expect(statedAllergens(said).join(" ")).toBe(tags);
});
