import { ServerProviderAccountBalance } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";

import { DEFAULT_DEEPSEEK_BASE_URL, type DeepSeekSettings } from "../settings.ts";

export interface DeepSeekConnection {
  readonly baseUrl: string;
  readonly apiKey: string;
}

export interface DeepSeekTool {
  readonly type: "function";
  readonly function: {
    readonly name: string;
    readonly description?: string | undefined;
    readonly parameters: object;
  };
}

export interface DeepSeekToolCall {
  readonly id: string;
  readonly type: "function";
  readonly function: { readonly name: string; readonly arguments: string };
}

export type DeepSeekChatMessage =
  | { readonly role: "system" | "user"; readonly content: string }
  | {
      readonly role: "assistant";
      readonly content: string | null;
      readonly reasoning_content?: string;
      readonly tool_calls?: ReadonlyArray<DeepSeekToolCall>;
    }
  | { readonly role: "tool"; readonly content: string; readonly tool_call_id: string };

const DeepSeekToolCallDelta = Schema.Struct({
  index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  id: Schema.optional(Schema.String),
  function: Schema.optional(
    Schema.Struct({
      name: Schema.optional(Schema.String),
      arguments: Schema.optional(Schema.String),
    }),
  ),
});

export interface DeepSeekUsage {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly cachedPromptTokens?: number;
  readonly reasoningTokens?: number;
}

export interface DeepSeekCompletionResult {
  readonly content: string;
  readonly reasoningContent: string;
  readonly model?: string;
  readonly finishReason?: string | null;
  readonly usage?: DeepSeekUsage;
}

export interface DeepSeekStreamDelta {
  readonly content?: string;
  readonly reasoningContent?: string;
  readonly toolCalls?: ReadonlyArray<typeof DeepSeekToolCallDelta.Type>;
  readonly model?: string;
  readonly finishReason?: string | null;
  readonly usage?: DeepSeekUsage;
}

export class DeepSeekApiError extends Schema.TaggedError<
  DeepSeekApiError,
  { readonly brand: unique symbol }
>()("DeepSeekApiError", {
  detail: Schema.String,
  status: Schema.optional(Schema.Number),
  code: Schema.optional(Schema.String),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.detail;
  }
}

const DeepSeekModelEntry = Schema.Struct({
  id: Schema.String,
});

const DeepSeekModelListResponse = Schema.Struct({
  data: Schema.Array(DeepSeekModelEntry),
});

const DeepSeekBalanceResponse = Schema.Struct({
  balance_infos: Schema.NonEmptyArray(
    ServerProviderAccountBalance.mapFields(({ currency, amount }) => ({
      currency,
      total_balance: amount,
    })),
  ),
});

const DeepSeekApiUsagePayload = Schema.Struct({
  prompt_tokens: Schema.optional(Schema.Number),
  completion_tokens: Schema.optional(Schema.Number),
  total_tokens: Schema.optional(Schema.Number),
  prompt_cache_hit_tokens: Schema.optional(Schema.Number),
  prompt_tokens_details: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        cached_tokens: Schema.optional(Schema.Number),
      }),
    ),
  ),
  completion_tokens_details: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        reasoning_tokens: Schema.optional(Schema.Number),
      }),
    ),
  ),
});

const DeepSeekChatCompletionResponse = Schema.Struct({
  model: Schema.optional(Schema.String),
  choices: Schema.Array(
    Schema.Struct({
      message: Schema.Struct({
        content: Schema.optional(Schema.NullOr(Schema.String)),
        reasoning_content: Schema.optional(Schema.NullOr(Schema.String)),
      }),
      finish_reason: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
  usage: Schema.optional(Schema.NullOr(DeepSeekApiUsagePayload)),
});

const DeepSeekStreamChunkResponse = Schema.Struct({
  model: Schema.optional(Schema.String),
  choices: Schema.optional(
    Schema.Array(
      Schema.Struct({
        delta: Schema.optional(
          Schema.Struct({
            content: Schema.optional(Schema.NullOr(Schema.String)),
            reasoning_content: Schema.optional(Schema.NullOr(Schema.String)),
            tool_calls: Schema.optional(Schema.NullOr(Schema.Array(DeepSeekToolCallDelta))),
          }),
        ),
        finish_reason: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
  usage: Schema.optional(Schema.NullOr(DeepSeekApiUsagePayload)),
});

const DeepSeekErrorEnvelope = Schema.Struct({
  error: Schema.optional(
    Schema.Struct({
      message: Schema.optional(Schema.String),
      code: Schema.optional(Schema.NullOr(Schema.String)),
      type: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
});

const decodeModelList = Schema.decodeUnknownEffect(DeepSeekModelListResponse);
const decodeBalance = Schema.decodeUnknownEffect(DeepSeekBalanceResponse);
const decodeChatCompletion = Schema.decodeUnknownEffect(DeepSeekChatCompletionResponse);
const decodeStreamChunk = Schema.decodeUnknownOption(
  Schema.fromJsonString(DeepSeekStreamChunkResponse),
);
const decodeErrorEnvelope = Schema.decodeUnknownOption(
  Schema.fromJsonString(DeepSeekErrorEnvelope),
);

export function resolveDeepSeekBaseUrl(
  settings: DeepSeekSettings,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const configured = settings.baseUrl.trim() || environment.DEEPSEEK_BASE_URL?.trim() || "";
  return (configured || DEFAULT_DEEPSEEK_BASE_URL).replace(/\/+$/, "");
}

export function resolveDeepSeekApiKey(
  settings: DeepSeekSettings,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const configured = typeof settings.apiKey === "string" ? settings.apiKey.trim() : "";
  if (configured) return configured;
  const configuredBaseUrl = settings.baseUrl.trim().replace(/\/+$/, "");
  const envBaseUrl = (environment.DEEPSEEK_BASE_URL?.trim() || DEFAULT_DEEPSEEK_BASE_URL).replace(
    /\/+$/,
    "",
  );
  if (
    configuredBaseUrl.length > 0 &&
    configuredBaseUrl !== DEFAULT_DEEPSEEK_BASE_URL &&
    configuredBaseUrl !== envBaseUrl
  ) {
    return "";
  }
  return environment.DEEPSEEK_API_KEY?.trim() || "";
}

export function resolveDeepSeekConnection(
  settings: DeepSeekSettings,
  environment: NodeJS.ProcessEnv = process.env,
): DeepSeekConnection {
  return {
    baseUrl: resolveDeepSeekBaseUrl(settings, environment),
    apiKey: resolveDeepSeekApiKey(settings, environment),
  };
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function validateDeepSeekBaseUrl(baseUrl: string): Effect.Effect<string, DeepSeekApiError> {
  return Effect.try({
    try: () => new URL(baseUrl),
    catch: () =>
      new DeepSeekApiError({
        detail: `Invalid DeepSeek base URL: ${baseUrl}`,
      }),
  }).pipe(
    Effect.flatMap((parsed) => {
      if (parsed.protocol === "https:") {
        return Effect.succeed(baseUrl.replace(/\/+$/, ""));
      }
      if (parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
        return Effect.succeed(baseUrl.replace(/\/+$/, ""));
      }
      return Effect.fail(
        new DeepSeekApiError({
          detail:
            "DeepSeek base URL must use https:// (http:// is only allowed for localhost/loopback).",
        }),
      );
    }),
  );
}

export function deepSeekEndpoint(baseUrl: string, suffix: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${suffix}`;
}

function normalizeUsage(
  usage: typeof DeepSeekApiUsagePayload.Type | null | undefined,
): DeepSeekUsage | undefined {
  if (!usage) return undefined;
  const promptTokens = usage.prompt_tokens ?? 0;
  const completionTokens = usage.completion_tokens ?? 0;
  const totalTokens = usage.total_tokens ?? promptTokens + completionTokens;
  const cachedPromptTokens =
    usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens;
  const reasoningTokens = usage.completion_tokens_details?.reasoning_tokens;
  return {
    promptTokens,
    completionTokens,
    totalTokens,
    ...(typeof cachedPromptTokens === "number" ? { cachedPromptTokens } : {}),
    ...(typeof reasoningTokens === "number" ? { reasoningTokens } : {}),
  };
}

function readHttpError(response: HttpClientResponse.HttpClientResponse) {
  return response.text.pipe(
    Effect.orElseSucceed(() => ""),
    Effect.map((body) => {
      const parsed = decodeErrorEnvelope(body);
      const apiError = Option.isSome(parsed) ? parsed.value.error : undefined;
      const code = apiError?.code ?? apiError?.type ?? undefined;
      if (response.status === 401 || response.status === 403) {
        return new DeepSeekApiError({
          status: response.status,
          ...(code ? { code } : {}),
          detail: `DeepSeek rejected the configured API key (HTTP ${response.status}).`,
        });
      }
      const message = apiError?.message?.trim();
      return new DeepSeekApiError({
        status: response.status,
        ...(code ? { code } : {}),
        detail: message
          ? `DeepSeek API returned HTTP ${response.status}: ${message}`
          : `DeepSeek API returned HTTP ${response.status}.`,
      });
    }),
  );
}

function executeRequest(
  httpClient: HttpClient.HttpClient,
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<HttpClientResponse.HttpClientResponse, DeepSeekApiError> {
  return httpClient.execute(request).pipe(
    Effect.mapError(
      (cause) =>
        new DeepSeekApiError({
          detail: `DeepSeek API request failed: ${cause.message}`,
          cause,
        }),
    ),
    Effect.filterOrElse(
      (response) => response.status >= 200 && response.status < 300,
      (response) => readHttpError(response).pipe(Effect.flatMap(Effect.fail)),
    ),
  );
}

export const listDeepSeekModels = Effect.fn("DeepSeekClient.listModels")(function* (
  connection: DeepSeekConnection,
) {
  const baseUrl = yield* validateDeepSeekBaseUrl(connection.baseUrl);
  const httpClient = yield* HttpClient.HttpClient;
  let request = HttpClientRequest.get(deepSeekEndpoint(baseUrl, "/models"));
  if (connection.apiKey) {
    request = HttpClientRequest.bearerToken(request, connection.apiKey);
  }
  const response = yield* executeRequest(httpClient, request);
  const raw = yield* response.json.pipe(
    Effect.mapError(
      (cause) =>
        new DeepSeekApiError({
          detail: "DeepSeek /models returned invalid JSON.",
          cause,
        }),
    ),
  );
  const decoded = yield* decodeModelList(raw).pipe(
    Effect.mapError(
      (cause) =>
        new DeepSeekApiError({
          detail: "DeepSeek /models response did not match the expected schema.",
          cause,
        }),
    ),
  );
  return decoded.data
    .map((entry) => entry.id.trim())
    .filter((id) => id.length > 0)
    .toSorted();
});

export const readDeepSeekBalances = Effect.fn("DeepSeekClient.readBalances")(function* (
  apiKey: string,
) {
  const httpClient = yield* HttpClient.HttpClient;
  const response = yield* executeRequest(
    httpClient,
    HttpClientRequest.get(deepSeekEndpoint(DEFAULT_DEEPSEEK_BASE_URL, "/user/balance")).pipe(
      HttpClientRequest.bearerToken(apiKey),
    ),
  );
  const raw = yield* response.json;
  const {
    balance_infos: [first, ...rest],
  } = yield* decodeBalance(raw);
  const toBalance = ({ currency, total_balance }: typeof first) => ({
    currency,
    amount: total_balance,
  });
  return [toBalance(first), ...rest.map(toBalance)] as const;
});

export const completeDeepSeekChat = Effect.fn("DeepSeekClient.completeChat")(function* (input: {
  readonly connection: DeepSeekConnection;
  readonly model: string;
  readonly messages: ReadonlyArray<DeepSeekChatMessage>;
}) {
  const baseUrl = yield* validateDeepSeekBaseUrl(input.connection.baseUrl);
  const httpClient = yield* HttpClient.HttpClient;
  let request = HttpClientRequest.post(deepSeekEndpoint(baseUrl, "/chat/completions")).pipe(
    HttpClientRequest.bodyJsonUnsafe({
      model: input.model,
      messages: input.messages,
      stream: false,
    }),
  );
  if (input.connection.apiKey) {
    request = HttpClientRequest.bearerToken(request, input.connection.apiKey);
  }
  const response = yield* executeRequest(httpClient, request);
  const raw = yield* response.json.pipe(
    Effect.mapError(
      (cause) =>
        new DeepSeekApiError({
          detail: "DeepSeek /chat/completions returned invalid JSON.",
          cause,
        }),
    ),
  );
  const decoded = yield* decodeChatCompletion(raw).pipe(
    Effect.mapError(
      (cause) =>
        new DeepSeekApiError({
          detail: "DeepSeek /chat/completions response did not match the expected schema.",
          cause,
        }),
    ),
  );
  const choice = decoded.choices[0];
  const usage = normalizeUsage(decoded.usage);
  return {
    content: choice?.message.content ?? "",
    reasoningContent: choice?.message.reasoning_content ?? "",
    ...(decoded.model ? { model: decoded.model } : {}),
    ...(choice?.finish_reason !== undefined ? { finishReason: choice.finish_reason } : {}),
    ...(usage ? { usage } : {}),
  } satisfies DeepSeekCompletionResult;
});

export const streamDeepSeekChat = Effect.fn("DeepSeekClient.streamChat")(function* (input: {
  readonly connection: DeepSeekConnection;
  readonly model: string;
  readonly messages: ReadonlyArray<DeepSeekChatMessage>;
  readonly tools?: ReadonlyArray<DeepSeekTool>;
  readonly onDelta: (delta: DeepSeekStreamDelta) => Effect.Effect<void>;
}) {
  const baseUrl = yield* validateDeepSeekBaseUrl(input.connection.baseUrl);
  const httpClient = yield* HttpClient.HttpClient;
  let request = HttpClientRequest.post(deepSeekEndpoint(baseUrl, "/chat/completions")).pipe(
    HttpClientRequest.setHeader("accept", "text/event-stream"),
    HttpClientRequest.bodyJsonUnsafe({
      model: input.model,
      messages: input.messages,
      stream: true,
      ...(input.tools?.length ? { tools: input.tools } : {}),
      stream_options: { include_usage: true },
    }),
  );
  if (input.connection.apiKey) {
    request = HttpClientRequest.bearerToken(request, input.connection.apiKey);
  }
  const response = yield* executeRequest(httpClient, request);
  const decoder = new TextDecoder();
  let buffer = "";
  let done = false;
  let sawFinishReason = false;

  const processLine = Effect.fnUntraced(function* (rawLine: string) {
    if (done) return;
    const line = rawLine.trim();
    if (!line || line.startsWith(":") || !line.startsWith("data:")) {
      return;
    }
    const payload = line.slice("data:".length).trim();
    if (!payload) return;
    if (payload === "[DONE]") {
      done = true;
      return;
    }
    const decoded = decodeStreamChunk(payload);
    if (Option.isNone(decoded)) {
      return;
    }
    const chunk = decoded.value;
    const choice = chunk.choices?.[0];
    const delta = choice?.delta;
    const usage = normalizeUsage(chunk.usage);
    const content = delta?.content ?? undefined;
    const reasoningContent = delta?.reasoning_content ?? undefined;
    const toolCalls = delta?.tool_calls ?? undefined;
    const finishReason = choice?.finish_reason;
    if (typeof finishReason === "string" && finishReason.length > 0) {
      sawFinishReason = true;
    }
    if (
      content !== undefined ||
      reasoningContent !== undefined ||
      toolCalls !== undefined ||
      chunk.model !== undefined ||
      finishReason !== undefined ||
      usage !== undefined
    ) {
      yield* input.onDelta({
        ...(content !== undefined ? { content } : {}),
        ...(reasoningContent !== undefined ? { reasoningContent } : {}),
        ...(toolCalls !== undefined ? { toolCalls } : {}),
        ...(chunk.model !== undefined ? { model: chunk.model } : {}),
        ...(finishReason !== undefined ? { finishReason } : {}),
        ...(usage !== undefined ? { usage } : {}),
      });
    }
  });

  yield* Stream.runForEachWhile(response.stream, (bytes) =>
    Effect.gen(function* () {
      if (done) return false;
      buffer += decoder.decode(bytes, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        yield* processLine(line);
        if (done) return false;
      }
      return !done;
    }),
  ).pipe(
    Effect.mapError(
      (cause) =>
        new DeepSeekApiError({
          detail: `DeepSeek stream interrupted: ${cause.message}`,
          cause,
        }),
    ),
  );

  const trailing = buffer + decoder.decode();
  if (trailing.trim().length > 0 && !done) {
    for (const line of trailing.split(/\r?\n/)) {
      yield* processLine(line);
    }
  }

  if (!done && !sawFinishReason) {
    return yield* new DeepSeekApiError({
      detail: "DeepSeek stream closed before completion.",
    });
  }
});
