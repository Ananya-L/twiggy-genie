// Edges of the small pure rules: every hour and month, every order second, every kind of return address.
import { describe, expect, test } from "vitest";
import { statusAfter } from "../lib/commerce/orders";
import { safeRedirect } from "../lib/oauth";
import { ideasForWeather, indiaNow } from "../lib/weather";

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MONTHS = Array.from({ length: 12 }, (_, m) => m + 1);

describe("food ideas", () => {
  test.each(HOURS)("hour %i gives ideas in every month and weather", (hour) => {
    for (const month of MONTHS) for (const [celsius, rain] of [[12, 0], [25, 0], [38, 0], [25, 4]]) {
      const { sky, ideas } = ideasForWeather(celsius, rain, hour, month);
      expect(ideas.length).toBeGreaterThanOrEqual(2);
      expect(new Set(ideas).size).toBe(ideas.length);
      expect(sky).toMatch(/^(Rainy|Hot|Cold|Mild) (summer|monsoon|autumn|winter) (morning|afternoon|evening|night|late night)$/);
    }
  });
  test.each([[4, "late night"], [5, "morning"], [10, "morning"], [11, "afternoon"], [15, "afternoon"], [16, "evening"], [18, "evening"], [19, "night"], [22, "night"], [23, "late night"]])("at %i it is %s", (hour, meal) => {
    expect(ideasForWeather(25, 0, hour, 10).sky).toBe(`Mild autumn ${meal}`);
  });
  test.each(MONTHS)("month %i: rain always wins over heat", (month) => {
    expect(ideasForWeather(40, 1, 13, month).sky.startsWith("Rainy")).toBe(true);
  });
  test("India is five and a half hours ahead, across midnight and new year", () => {
    expect(indiaNow(new Date("2026-06-30T18:29:00Z"))).toEqual({ hour: 23, month: 6 });
    expect(indiaNow(new Date("2026-06-30T18:30:00Z"))).toEqual({ hour: 0, month: 7 });
  });
});

describe("order status over time", () => {
  test.each([[-3600, "SCHEDULED"], [-1, "SCHEDULED"], [0, "PLACED"], [19, "PLACED"], [20, "ACCEPTED"], [119, "ACCEPTED"], [120, "PREPARING"], [209, "PREPARING"], [210, "OUT_FOR_DELIVERY"], [299, "OUT_FOR_DELIVERY"], [300, "DELIVERED"], [86_400, "DELIVERED"]])("after %i seconds: %s", (seconds, status) => {
    expect(statusAfter(seconds)).toBe(status);
  });
  test("it never goes backwards", () => {
    const order = ["SCHEDULED", "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
    let last = 0;
    for (let s = -60; s <= 400; s++) {
      const now = order.indexOf(statusAfter(s));
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });
});

describe("where OAuth may send a person back", () => {
  test.each(["https://claude.ai/cb", "https://app.example.com:8443/a?b=1", "http://localhost/cb", "http://127.0.0.1:1/cb", "http://[::1]:9/cb", "vscode://ext/cb"])("allows %s", (url) => {
    expect(safeRedirect(url)).toBe(true);
  });
  test.each(["", "/relative", "//evil.example", "http://localhost.evil.example/cb", "http://127.0.0.1.evil.example/", "http://10.0.0.1/cb", "JAVASCRIPT:alert(1)", "file:///etc/passwd", "vbscript:x", "blob:https://a/b", "ftp://a.example/x", `https://a.example/${"x".repeat(300)}`])("refuses %s", (url) => {
    expect(safeRedirect(url)).toBe(false);
  });
});
