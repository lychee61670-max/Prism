import { describe, expect, it } from "@effect/vitest";
import { CODEX_LOCAL_MODEL_PRESETS } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { codexAppServerArgs } from "./codexLaunchArgs.ts";
import {
  CODEX_LOCAL_MODEL_API_KEY_ENV,
  CODEX_LOCAL_MODEL_PROVIDER_ID,
  codexLocalModelEnvironment,
  codexLocalModelLaunchArgs,
  discoverCodexLocalModels,
  normalizeCodexLocalBaseUrl,
} from "./codexLocalModels.ts";

describe("codexLocalModels", () => {
  it("uses the wire API each local server preset serves", () => {
    expect(CODEX_LOCAL_MODEL_PRESETS).toEqual([
      { id: "ollama", label: "Ollama", baseUrl: "http://127.0.0.1:11434/v1", wireApi: "responses" },
      {
        id: "lmstudio",
        label: "LM Studio",
        baseUrl: "http://127.0.0.1:1234/v1",
        wireApi: "responses",
      },
      { id: "mlx", label: "MLX-LM", baseUrl: "http://127.0.0.1:8080/v1", wireApi: "chat" },
    ]);
  });
  it("normalizes local base URLs and rejects invalid ones", () => {
    expect(normalizeCodexLocalBaseUrl("http://127.0.0.1:11434/v1/")).toBe(
      "http://127.0.0.1:11434/v1",
    );
    expect(normalizeCodexLocalBaseUrl("  http://localhost:1234/v1///  ")).toBe(
      "http://localhost:1234/v1",
    );
    expect(normalizeCodexLocalBaseUrl("")).toBeNull();
    expect(normalizeCodexLocalBaseUrl("   ")).toBeNull();
    expect(normalizeCodexLocalBaseUrl("ftp://127.0.0.1:11434/v1")).toBeNull();
    expect(normalizeCodexLocalBaseUrl("not-a-url")).toBeNull();
  });

  it("injects Codex -c overrides for local model endpoints", () => {
    const args = codexLocalModelLaunchArgs(
      {
        localBaseUrl: "http://127.0.0.1:11434/v1/",
        localWireApi: "responses",
        localApiKey: "",
      },
      "--search",
    );

    const parsed = codexAppServerArgs(args);
    expect(parsed).toContain('model_provider="relay_local"');
    expect(parsed).toContain('model_providers.prism_local.base_url="http://127.0.0.1:11434/v1"');
    expect(parsed).toContain(
      `model_providers.${CODEX_LOCAL_MODEL_PROVIDER_ID}.base_url="http://127.0.0.1:11434/v1"`,
    );
    expect(parsed).toContain(
      `model_providers.${CODEX_LOCAL_MODEL_PROVIDER_ID}.wire_api="responses"`,
    );
    expect(parsed).toContain(
      `model_providers.${CODEX_LOCAL_MODEL_PROVIDER_ID}.requires_openai_auth=false`,
    );
    expect(args).not.toContain("env_key=");
    expect(parsed[parsed.length - 1]).toBe("--search");
  });

  it("adds env_key and environment variable when a local API key is configured", () => {
    const config = {
      localBaseUrl: "http://127.0.0.1:8080/v1",
      localWireApi: "responses" as const,
      localApiKey: "local-secret-token",
    };

    const parsed = codexAppServerArgs(codexLocalModelLaunchArgs(config, ""));
    expect(parsed).toContain(
      `model_providers.${CODEX_LOCAL_MODEL_PROVIDER_ID}.wire_api="responses"`,
    );
    expect(parsed).toContain(
      `model_providers.${CODEX_LOCAL_MODEL_PROVIDER_ID}.env_key=${JSON.stringify(CODEX_LOCAL_MODEL_API_KEY_ENV)}`,
    );

    const env = codexLocalModelEnvironment(config, { EXISTING: "1" });
    expect(env).toEqual({
      EXISTING: "1",
      [CODEX_LOCAL_MODEL_API_KEY_ENV]: "local-secret-token",
    });
  });

  it("omits env_key and bearer token env for non-loopback cleartext HTTP inference", () => {
    const config = {
      localBaseUrl: "http://192.168.1.50:11434/v1",
      localWireApi: "responses" as const,
      localApiKey: "sk-secret-lan",
    };

    const parsed = codexAppServerArgs(codexLocalModelLaunchArgs(config, ""));
    expect(parsed.some((entry) => entry.includes(".env_key="))).toBe(false);

    const env = codexLocalModelEnvironment(config, { EXISTING: "1" });
    expect(env).toEqual({ EXISTING: "1" });
  });

  it("does not fall back to OpenAI when localBaseUrl is non-empty but invalid", () => {
    const parsed = codexAppServerArgs(
      codexLocalModelLaunchArgs(
        {
          localBaseUrl: "127.0.0.1:11434/v1",
          localWireApi: "responses",
          localApiKey: "unused-token",
        },
        "",
      ),
    );
    expect(parsed).toContain(`model_provider=${JSON.stringify(CODEX_LOCAL_MODEL_PROVIDER_ID)}`);
    expect(parsed).toContain(
      `model_providers.${CODEX_LOCAL_MODEL_PROVIDER_ID}.requires_openai_auth=false`,
    );
  });

  it("passes through unchanged when no localBaseUrl is configured", () => {
    expect(
      codexLocalModelLaunchArgs(
        { localBaseUrl: "", localWireApi: "chat", localApiKey: "" },
        "--foo",
      ),
    ).toBe("--foo");
    expect(
      codexLocalModelEnvironment({ localBaseUrl: "", localApiKey: "unused" }, { A: "1" }),
    ).toEqual({ A: "1" });
  });

  it.effect("discovers and deduplicates models from OpenAI-compatible /v1/models", () =>
    Effect.gen(function* () {
      const fetchImpl: typeof fetch = async (url, init) => {
        expect(url).toBe("http://127.0.0.1:11434/v1/models");
        expect(init?.headers).toEqual({
          Accept: "application/json",
          Authorization: "Bearer test-key",
        });
        return new Response(
          JSON.stringify({
            data: [{ id: "qwen2.5-vl:7b" }, { id: "qwen3-coder:30b" }, { id: "qwen2.5-vl:7b" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };

      const result = yield* discoverCodexLocalModels({
        baseUrl: "http://127.0.0.1:11434/v1",
        apiKey: "test-key",
        fetchImpl,
      });

      expect(result.error).toBeUndefined();
      expect(result.models.map((m) => m.slug)).toEqual(["qwen2.5-vl:7b", "qwen3-coder:30b"]);
    }),
  );

  it.effect("returns a helpful warning when the local server is unreachable", () =>
    Effect.gen(function* () {
      const fetchImpl: typeof fetch = async () => {
        throw new Error("ECONNREFUSED");
      };

      const result = yield* discoverCodexLocalModels({
        baseUrl: "http://127.0.0.1:11434/v1",
        fetchImpl,
      });

      expect(result.models).toEqual([]);
      expect(result.error).toContain("Could not reach local model endpoint");
    }),
  );

  it.effect("refuses to send a bearer token over non-loopback cleartext HTTP", () =>
    Effect.gen(function* () {
      let called = false;
      const fetchImpl: typeof fetch = async () => {
        called = true;
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      };

      const result = yield* discoverCodexLocalModels({
        baseUrl: "http://192.168.1.50:11434/v1",
        apiKey: "secret-token",
        fetchImpl,
      });

      expect(called).toBe(false);
      expect(result.models).toEqual([]);
      expect(result.error).toContain("unencrypted HTTP");
    }),
  );
});
