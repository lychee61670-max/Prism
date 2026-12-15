import { describe, expect, it } from "vite-plus/test";
import { BUILT_IN_DRIVERS, BUILT_IN_USAGE_DRIVERS } from "./builtInDrivers.ts";

describe("builtInDrivers", () => {
  it("registers Codex, Antigravity, DeepSeek, and Local Models drivers", () => {
    expect(BUILT_IN_DRIVERS.map((driver) => driver.driverKind)).toEqual([
      "codex",
      "antigravity",
      "deepseek",
      "local",
    ]);
    expect(BUILT_IN_USAGE_DRIVERS.map((driver) => driver.driverKind)).toEqual([
      "codex",
      "antigravity",
    ]);
  });
});
