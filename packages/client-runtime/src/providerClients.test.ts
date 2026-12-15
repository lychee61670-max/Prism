import { describe, expect, it } from "vite-plus/test";
import { providerClients } from "./providerClients.ts";

describe("providerClients", () => {
  it("registers Codex, Antigravity, DeepSeek, and Local Models client definitions", () => {
    expect(providerClients.definitions.map((definition) => definition.driverKind)).toEqual([
      "codex",
      "antigravity",
      "deepseek",
      "local",
    ]);
  });
});
