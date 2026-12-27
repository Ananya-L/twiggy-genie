import { expect, test } from "vitest";
import { split } from "../lib/commerce/split";

test("each person's lines add up, biggest first", () => {
  expect(split([{ member: "Ravi", line_total: 100 }, { member: "Meena", line_total: 300 }, { member: "ravi", line_total: 50 }]))
    .toEqual([{ member: "Meena", amount: 300 }, { member: "Ravi", amount: 150 }]);
  expect(split([])).toEqual([]);
});
