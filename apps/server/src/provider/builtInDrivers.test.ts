import { describe, expect, it } from "vite-plus/test";
import { BUILT_IN_DRIVERS, BUILT_IN_USAGE_DRIVERS } from "./builtInDrivers.ts";

describe("builtInDrivers", () => {
  it("registers only Codex and Antigravity drivers", () => {
    expect(BUILT_IN_DRIVERS.map((driver) => driver.driverKind)).toEqual(["codex", "antigravity"]);
    expect(BUILT_IN_USAGE_DRIVERS.map((driver) => driver.driverKind)).toEqual([
      "codex",
      "antigravity",
    ]);
  });
});
