import { describe, expect, it, vi } from "vite-plus/test";

import { hasCloudPublicConfig, resolveCloudPublicConfig } from "./publicConfig";

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {},
    },
  },
}));

describe("resolveCloudPublicConfig", () => {
  it("disables Clerk and relay configuration while preserving observability settings", () => {
    expect(
      resolveCloudPublicConfig({
        clerk: { publishableKey: "pk_test_example", jwtTemplate: "t3-relay" },
        relay: { url: "https://relay.example.test" },
        observability: {
          tracesUrl: "https://otel.example.test/v1/traces",
          tracesDataset: "mobile",
          tracesToken: "tok",
        },
      }),
    ).toEqual({
      clerk: {
        publishableKey: null,
        jwtTemplate: null,
      },
      relay: {
        url: null,
      },
      observability: {
        tracesUrl: "https://otel.example.test/v1/traces",
        tracesDataset: "mobile",
        tracesToken: "tok",
      },
    });
    expect(hasCloudPublicConfig()).toBe(false);
  });
});
