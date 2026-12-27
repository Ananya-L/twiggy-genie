import { expect, test, vi } from "vitest";
import { chatModel } from "../lib/genie/model";

const fake = (run: () => Promise<unknown>) => ({ specificationVersion: "v4", provider: "test", modelId: "m", supportedUrls: {}, doGenerate: run, doStream: run }) as never;

test("the backup model answers only when the first one fails", async () => {
  const backup = vi.fn(async () => "backup");
  expect(await chatModel(fake(async () => "primary"), fake(backup)).doStream({} as never)).toBe("primary");
  expect(backup).not.toHaveBeenCalled();
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await chatModel(fake(async () => { throw new Error("down"); }), fake(backup)).doStream({} as never)).toBe("backup");
});
