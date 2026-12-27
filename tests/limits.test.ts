// Boundaries: temperatures that change the ideas, keys that switch things on, voices that get picked.
import { afterEach, expect, test, vi } from "vitest";
import { pickVoice } from "../app/_ui/voice";
import { isAdmin } from "../lib/admin";
import { keys } from "../lib/razorpay";
import { ideasForWeather } from "../lib/weather";

afterEach(() => vi.unstubAllEnvs());

test.each([[28, 5, "Hot"], [27, 5, "Mild"], [30, 10, "Hot"], [29, 10, "Mild"], [22, 1, "Cold"], [23, 1, "Mild"], [20, 8, "Cold"], [21, 8, "Mild"]])("%i degrees in month %i feels %s", (celsius, month, feel) => {
  expect(ideasForWeather(celsius, 0, 13, month).sky.split(" ")[0]).toBe(feel);
});

test.each(["", "rzp_live_x", "RZP_TEST_x", "test_x", " rzp_test_x"])("payment key %j stays off", (id) => {
  vi.stubEnv("RAZORPAY_KEY_ID", id);
  vi.stubEnv("RAZORPAY_KEY_SECRET", "s");
  expect(keys()).toBeUndefined();
});

test("a payment key without its secret stays off", () => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_x");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "");
  expect(keys()).toBeUndefined();
});

test.each([[15, false], [16, true]])("an admin key of %i characters works: %s", (length, works) => {
  const key = "k".repeat(length);
  vi.stubEnv("ADMIN_KEY", key);
  expect(isAdmin(key)).toBe(works);
  expect(isAdmin(`${key}x`)).toBe(false);
});

test.each(["क्या चाहिए", "Kya chahiye?", "Cart mein add kar diya"])("%s is read by the Hindi voice", (text) => {
  expect(pickVoice([{ name: "A", lang: "en-IN" }, { name: "B", lang: "hi_IN" }], text)?.name).toBe("B");
});
