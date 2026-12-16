import type { LocalModelsSettings, ServerProviderModel } from "@t3tools/contracts";
import { createModelCapabilities } from "@t3tools/shared/model";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const CODEX_LOCAL_MODEL_PROVIDER_ID = "relay_local";
export const CODEX_LOCAL_MODEL_API_KEY_ENV = "RELAY_LOCAL_MODEL_API_KEY";

const LEGACY_CODEX_LOCAL_MODEL_PROVIDER_ID = "prism_local";

const LOCAL_MODELS_DISCOVERY_TIMEOUT_MS = 3_000;

const OpenAiModelsResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
    }),
  ),
});
const decodeOpenAiModelsResponse = Schema.decodeUnknownOption(OpenAiModelsResponse);

const quoteCliArg = (value: string) => `"${value.replace(/["\\$`]/g, "\\$&")}"`;

export function normalizeCodexLocalBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (trimmed.length === 0) return null;
  const withoutTrailingSlash = trimmed.replace(/\/+$/u, "");
  const parsed = URL.parse(withoutTrailingSlash);
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    return null;
  }
  return withoutTrailingSlash;
}

export function resolveCodexLocalApiKey(
  value: LocalModelsSettings["localApiKey"] | undefined,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const isLoopbackHostname = (hostname: string): boolean => {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  return (
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "0:0:0:0:0:0:0:1" ||
    /^127(?:\.\d{1,3}){3}$/u.test(normalized)
  );
};

const allowsBearerTokenForEndpoint = (baseUrl: string): boolean => {
  const parsed = URL.parse(baseUrl);
  if (!parsed) return false;
  if (parsed.protocol === "https:") return true;
  return parsed.protocol === "http:" && isLoopbackHostname(parsed.hostname);
};

export function codexLocalModelLaunchArgs(
  config: Pick<LocalModelsSettings, "localBaseUrl" | "localWireApi" | "localApiKey">,
  launchArgs: string,
): string {
  const rawBaseUrl = config.localBaseUrl.trim();
  if (rawBaseUrl.length === 0) return launchArgs;
  const baseUrl = normalizeCodexLocalBaseUrl(rawBaseUrl);

  const wireApi = config.localWireApi === "chat" ? "chat" : "responses";
  const apiKey =
    baseUrl !== null && allowsBearerTokenForEndpoint(baseUrl)
      ? resolveCodexLocalApiKey(config.localApiKey)
      : undefined;
  const overrides = [
    `model_provider=${JSON.stringify(CODEX_LOCAL_MODEL_PROVIDER_ID)}`,
    // Codex rollouts can reference the provider ID they were created with.
    ...[CODEX_LOCAL_MODEL_PROVIDER_ID, LEGACY_CODEX_LOCAL_MODEL_PROVIDER_ID].flatMap((id) => [
      `model_providers.${id}.name=${JSON.stringify("Local Model")}`,
      `model_providers.${id}.base_url=${JSON.stringify(baseUrl ?? rawBaseUrl)}`,
      `model_providers.${id}.wire_api=${JSON.stringify(wireApi)}`,
      `model_providers.${id}.requires_openai_auth=false`,
      ...(apiKey !== undefined
        ? [`model_providers.${id}.env_key=${JSON.stringify(CODEX_LOCAL_MODEL_API_KEY_ENV)}`]
        : []),
    ]),
  ]
    .map((setting) => `-c ${quoteCliArg(setting)}`)
    .join(" ");

  const trimmedLaunchArgs = (launchArgs ?? "").trim();
  return trimmedLaunchArgs.length > 0 ? `${overrides} ${trimmedLaunchArgs}` : overrides;
}

export function codexLocalModelEnvironment(
  config: Pick<LocalModelsSettings, "localBaseUrl" | "localApiKey">,
  environment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const baseUrl = normalizeCodexLocalBaseUrl(config.localBaseUrl);
  if (baseUrl === null || !allowsBearerTokenForEndpoint(baseUrl)) return environment;
  const apiKey = resolveCodexLocalApiKey(config.localApiKey);
  if (apiKey === undefined) return environment;
  return {
    ...environment,
    [CODEX_LOCAL_MODEL_API_KEY_ENV]: apiKey,
  };
}

export interface CodexLocalModelsDiscoveryResult {
  readonly models: ReadonlyArray<ServerProviderModel>;
  readonly error?: string | undefined;
}

export const discoverCodexLocalModels = Effect.fn("discoverCodexLocalModels")(function* (input: {
  readonly baseUrl: string;
  readonly apiKey?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fetchImpl?: typeof globalThis.fetch | undefined;
}): Effect.fn.Return<CodexLocalModelsDiscoveryResult> {
  const baseUrl = normalizeCodexLocalBaseUrl(input.baseUrl);
  if (baseUrl === null) {
    return { models: [], error: `Invalid local model endpoint URL: ${input.baseUrl}` };
  }

  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  const endpoint = `${baseUrl}/models`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (input.apiKey) {
    if (!allowsBearerTokenForEndpoint(baseUrl)) {
      return {
        models: [],
        error: `Refusing to send a bearer token over unencrypted HTTP to non-loopback endpoint ${baseUrl}. Use https:// or a loopback address.`,
      };
    }
    headers.Authorization = `Bearer ${input.apiKey}`;
  }

  return yield* Effect.tryPromise({
    try: async () => {
      const response = await fetchFn(endpoint, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(input.timeoutMs ?? LOCAL_MODELS_DISCOVERY_TIMEOUT_MS),
      });
      if (!response.ok) {
        return {
          models: [],
          error: `Local model endpoint ${baseUrl} returned HTTP ${response.status}.`,
        } satisfies CodexLocalModelsDiscoveryResult;
      }
      const json: unknown = await response.json();
      const decoded = decodeOpenAiModelsResponse(json);
      if (decoded._tag === "None") {
        return {
          models: [],
          error: `Local model endpoint ${baseUrl} did not return an OpenAI-compatible /models list.`,
        } satisfies CodexLocalModelsDiscoveryResult;
      }

      const seen = new Set<string>();
      const models: Array<ServerProviderModel> = [];
      for (const entry of decoded.value.data) {
        const id = entry.id.trim();
        if (id.length === 0 || seen.has(id)) continue;
        seen.add(id);
        models.push({
          slug: id,
          name: id,
          isCustom: false,
          capabilities: createModelCapabilities({ optionDescriptors: [] }),
        });
      }
      return { models } satisfies CodexLocalModelsDiscoveryResult;
    },
    catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
  }).pipe(
    Effect.catch((reason) =>
      Effect.succeed({
        models: [],
        error: `Could not reach local model endpoint ${baseUrl} (${reason}). Make sure Ollama, LM Studio, or MLX-LM is running.`,
      } satisfies CodexLocalModelsDiscoveryResult),
    ),
  );
});
