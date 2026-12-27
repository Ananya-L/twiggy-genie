import { expect, test } from "vitest";
import { costUsd } from "../lib/genie/cost";

test("cached input is charged at the cached rate, not twice", () => {
  expect(costUsd({ inputTokens: 1_000_000, outputTokens: 0 })).toBeCloseTo(0.1);
  expect(costUsd({ inputTokens: 1_000_000, inputTokenDetails: { cacheReadTokens: 1_000_000 } })).toBeCloseTo(0.01);
  expect(costUsd({ outputTokens: 1_000_000 })).toBeCloseTo(0.5);
  expect(costUsd({})).toBe(0);
});
