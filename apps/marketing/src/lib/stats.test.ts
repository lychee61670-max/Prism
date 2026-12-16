import { afterEach, expect, it, vi } from "vite-plus/test";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("publishes the formatted GitHub star count when available", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ stargazers_count: 1532 }));

  const { MARKETING_STATS } = await import("./stats");
  expect(MARKETING_STATS.githubStars).toBe("1k+");
});

it.each([
  () => Promise.reject(new Error("network unavailable")),
  async () => new Response(null, { status: 403 }),
  async () => Response.json({}),
])("omits the star count when GitHub cannot provide it", async (fetch) => {
  vi.stubGlobal("fetch", fetch);

  const { MARKETING_STATS } = await import("./stats");
  expect(MARKETING_STATS.githubStars).toBeNull();
});
