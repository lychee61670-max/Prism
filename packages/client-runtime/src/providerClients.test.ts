import { describe, expect, it } from "vite-plus/test";
import { providerClients } from "./providerClients.ts";

describe("providerClients", () => {
  it("registers only Codex and Antigravity client definitions", () => {
    expect(providerClients.definitions.map((definition) => definition.driverKind)).toEqual([
      "codex",
      "antigravity",
    ]);
  });
});
