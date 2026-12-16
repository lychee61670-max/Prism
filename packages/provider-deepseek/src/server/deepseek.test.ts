import {
  EnvironmentId,
  MessageId,
  NodeId,
  ProjectId,
  ProviderInstanceId,
  ProviderSessionId,
  ProviderThreadId,
  RunAttemptId,
  RunId,
  secretSettingsFields,
  ThreadId,
  TurnItemId,
  type OrchestrationV2AppThread,
} from "@t3tools/contracts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import { deepSeekClient } from "../client.ts";
import { DeepSeekSettings } from "../settings.ts";
import { DeepSeekAdapterV2Driver } from "./adapter.ts";
import {
  resolveDeepSeekApiKey,
  resolveDeepSeekBaseUrl,
  streamDeepSeekChat,
  validateDeepSeekBaseUrl,
} from "./client.ts";
import { checkDeepSeekProviderStatus } from "./status.ts";
import { makeDeepSeekTextGeneration } from "./textGeneration.ts";

const decodeSettings = Schema.decodeSync(DeepSeekSettings);

function makeJsonResponse(
  request: HttpClientRequest.HttpClientRequest,
  status: number,
  body: unknown,
): HttpClientResponse.HttpClientResponse {
  return HttpClientResponse.fromWeb(
    request,
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

function makeSseResponse(
  request: HttpClientRequest.HttpClientRequest,
  chunks: ReadonlyArray<string>,
): HttpClientResponse.HttpClientResponse {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return HttpClientResponse.fromWeb(
    request,
    new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }),
  );
}

function makeMockAppThread(now: DateTime.Utc): OrchestrationV2AppThread {
  return {
    id: ThreadId.make("thread-1"),
    projectId: ProjectId.make("project-1"),
    title: "DeepSeek Test",
    providerInstanceId: ProviderInstanceId.make("deepseek"),
    modelSelection: {
      instanceId: ProviderInstanceId.make("deepseek"),
      model: "deepseek-reasoner",
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: ThreadId.make("thread-1"),
    },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "web",
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
  };
}

describe("DeepSeek settings and client", () => {
  it("marks apiKey as a secret setting and resolves env fallbacks", () => {
    expect(deepSeekClient.driverKind).toBe("deepseek");
    expect(secretSettingsFields(DeepSeekSettings)).toEqual(["apiKey"]);

    const settings = decodeSettings({});
    expect(resolveDeepSeekBaseUrl(settings, {})).toBe("https://api.deepseek.com");
    expect(
      resolveDeepSeekBaseUrl(settings, { DEEPSEEK_BASE_URL: "https://proxy.example.com/v1/" }),
    ).toBe("https://proxy.example.com/v1");
    expect(resolveDeepSeekApiKey(settings, { DEEPSEEK_API_KEY: "sk-env-key" })).toBe("sk-env-key");
    const customEndpointSettings = decodeSettings({ baseUrl: "https://custom.example.com/v1" });
    expect(resolveDeepSeekApiKey(customEndpointSettings, { DEEPSEEK_API_KEY: "sk-env-key" })).toBe(
      "",
    );
    const customWithKey = decodeSettings({
      baseUrl: "https://custom.example.com/v1",
      apiKey: "sk-custom-key",
    });
    expect(resolveDeepSeekApiKey(customWithKey, { DEEPSEEK_API_KEY: "sk-env-key" })).toBe(
      "sk-custom-key",
    );
  });

  it.effect("rejects plaintext remote http:// base URLs while allowing https:// and loopback", () =>
    Effect.gen(function* () {
      expect(yield* validateDeepSeekBaseUrl("https://api.deepseek.com/")).toBe(
        "https://api.deepseek.com",
      );
      expect(yield* validateDeepSeekBaseUrl("http://127.0.0.1:8080/v1/")).toBe(
        "http://127.0.0.1:8080/v1",
      );
      expect(yield* validateDeepSeekBaseUrl("http://localhost:8080")).toBe("http://localhost:8080");
      const exit = yield* Effect.exit(validateDeepSeekBaseUrl("http://remote.example.com/v1"));
      expect(exit._tag).toBe("Failure");
    }),
  );

  it.effect("fails when SSE stream closes before [DONE] or finish_reason", () =>
    Effect.gen(function* () {
      const httpClient = HttpClient.make((request) =>
        Effect.succeed(
          makeSseResponse(request, [
            'data: {"model":"deepseek-chat","choices":[{"delta":{"content":"partial"}}]}\n\n',
          ]),
        ),
      );
      const exit = yield* Effect.exit(
        streamDeepSeekChat({
          connection: { baseUrl: "https://api.deepseek.com", apiKey: "sk-test" },
          model: "deepseek-chat",
          messages: [{ role: "user", content: "hi" }],
          onDelta: () => Effect.void,
        }).pipe(Effect.provideService(HttpClient.HttpClient, httpClient)),
      );
      expect(exit._tag).toBe("Failure");
    }),
  );

  it.effect("completes immediately on [DONE] even if the response stream stays open", () =>
    Effect.gen(function* () {
      const encoder = new TextEncoder();
      const httpClient = HttpClient.make((request) => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                'data: {"model":"deepseek-chat","choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
              ),
            );
            // Intentionally do not close the controller to verify we stop on [DONE].
          },
        });
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            new Response(stream, {
              status: 200,
              headers: { "content-type": "text/event-stream" },
            }),
          ),
        );
      });
      const chunks: string[] = [];
      yield* streamDeepSeekChat({
        connection: { baseUrl: "https://api.deepseek.com", apiKey: "sk-test" },
        model: "deepseek-chat",
        messages: [{ role: "user", content: "hi" }],
        onDelta: (delta) =>
          Effect.sync(() => {
            if (delta.content) chunks.push(delta.content);
          }),
      }).pipe(Effect.provideService(HttpClient.HttpClient, httpClient));
      expect(chunks).toEqual(["ok"]);
    }),
  );
});

describe("checkDeepSeekProviderStatus", () => {
  it.effect("reports unauthenticated warning when no API key is configured", () =>
    Effect.gen(function* () {
      const snapshot = yield* checkDeepSeekProviderStatus(decodeSettings({}), {});
      expect(snapshot.status).toBe("warning");
      expect(snapshot.auth.status).toBe("unauthenticated");
      expect(snapshot.models.map((m) => m.slug)).toEqual(["deepseek-chat", "deepseek-reasoner"]);
    }).pipe(
      Effect.provideService(
        HttpClient.HttpClient,
        HttpClient.make(() => Effect.die("should not call HTTP without an API key")),
      ),
    ),
  );

  it.effect("reports ready with discovered models and the account's balances", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) => {
        expect(request.headers["authorization"]).toBe("Bearer sk-test-123");
        if (request.url === "https://api.deepseek.com/user/balance") {
          return Effect.succeed(
            makeJsonResponse(request, 200, {
              is_available: true,
              balance_infos: [
                { currency: "USD", total_balance: "0.00", granted_balance: "0.00" },
                { currency: "CNY", total_balance: "12.34" },
              ],
            }),
          );
        }
        expect(request.url).toBe("https://api.deepseek.com/models");
        return Effect.succeed(
          makeJsonResponse(request, 200, {
            data: [{ id: "deepseek-chat" }, { id: "deepseek-reasoner" }, { id: "deepseek-v3" }],
          }),
        );
      });

      const snapshot = yield* checkDeepSeekProviderStatus(
        decodeSettings({ apiKey: "sk-test-123" }),
        {},
      ).pipe(Effect.provideService(HttpClient.HttpClient, client));

      expect(snapshot.status).toBe("ready");
      expect(snapshot.auth.status).toBe("authenticated");
      expect(snapshot.usageLimits?.balances).toEqual([
        { currency: "USD", amount: "0.00" },
        { currency: "CNY", amount: "12.34" },
      ]);
      expect(snapshot.models.map((m) => m.slug)).toEqual([
        "deepseek-chat",
        "deepseek-reasoner",
        "deepseek-v3",
      ]);
    }),
  );

  it.effect("probes account balances for the official endpoint with an explicit default port", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) =>
        Effect.succeed(
          request.url === "https://api.deepseek.com/user/balance"
            ? makeJsonResponse(request, 200, {
                balance_infos: [{ currency: "USD", total_balance: "1.23" }],
              })
            : makeJsonResponse(request, 200, { data: [] }),
        ),
      );
      const snapshot = yield* checkDeepSeekProviderStatus(
        decodeSettings({ apiKey: "sk-test-123", baseUrl: "https://api.deepseek.com:443/v1/" }),
        {},
      ).pipe(Effect.provideService(HttpClient.HttpClient, client));
      expect(snapshot.status).toBe("ready");
      expect(snapshot.usageLimits?.balances).toEqual([{ currency: "USD", amount: "1.23" }]);
    }),
  );

  it.effect("keeps model status ready when the balance endpoint fails", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) =>
        Effect.succeed(
          request.url.endsWith("/user/balance")
            ? makeJsonResponse(request, 503, {})
            : makeJsonResponse(request, 200, { data: [] }),
        ),
      );
      const snapshot = yield* checkDeepSeekProviderStatus(
        decodeSettings({ apiKey: "sk-test-123" }),
        {},
      ).pipe(Effect.provideService(HttpClient.HttpClient, client));
      expect(snapshot.status).toBe("ready");
      expect(snapshot.usageLimits?.unavailable?.reason).toBe("probeFailed");
    }),
  );

  it.effect("does not probe account balances for a custom endpoint", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) => {
        expect(request.url).toBe("https://proxy.example/v1/models");
        return Effect.succeed(makeJsonResponse(request, 200, { data: [] }));
      });
      const snapshot = yield* checkDeepSeekProviderStatus(
        decodeSettings({ apiKey: "proxy-key", baseUrl: "https://proxy.example/v1" }),
        {},
      ).pipe(Effect.provideService(HttpClient.HttpClient, client));
      expect(snapshot.status).toBe("ready");
      expect(snapshot.usageLimits).toBeUndefined();
    }),
  );

  it.effect("reports auth error on HTTP 401", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) =>
        Effect.succeed(
          makeJsonResponse(request, 401, { error: { message: "Authentication Fails" } }),
        ),
      );

      const snapshot = yield* checkDeepSeekProviderStatus(
        decodeSettings({ apiKey: "sk-bad" }),
        {},
      ).pipe(Effect.provideService(HttpClient.HttpClient, client));

      expect(snapshot.status).toBe("error");
      expect(snapshot.auth.status).toBe("unauthenticated");
      expect(snapshot.message).toContain("HTTP 401");
    }),
  );
});

describe("makeDeepSeekTextGeneration", () => {
  it.effect("generates structured JSON replies via /chat/completions", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) => {
        expect(request.url).toBe("https://api.deepseek.com/chat/completions");
        expect(request.headers["authorization"]).toBe("Bearer sk-text");
        return Effect.succeed(
          makeJsonResponse(request, 200, {
            model: "deepseek-chat",
            choices: [
              {
                message: { content: JSON.stringify({ title: "Add DeepSeek API" }) },
                finish_reason: "stop",
              },
            ],
          }),
        );
      });

      const textGen = yield* makeDeepSeekTextGeneration(
        decodeSettings({ apiKey: "sk-text" }),
        {},
      ).pipe(Effect.provideService(HttpClient.HttpClient, client));

      const result = yield* textGen.generateThreadTitle({
        cwd: "/tmp",
        message: "Add DeepSeek API provider to Relay",
        modelSelection: {
          instanceId: ProviderInstanceId.make("deepseek"),
          model: "deepseek-chat",
        },
      });

      expect(result.title).toBe("Add DeepSeek API");
    }),
  );
});

describe("DeepSeekAdapterV2Driver", () => {
  it.effect("continues after streamed tool calls and retains conversation messages", () =>
    Effect.gen(function* () {
      const capturedBodies: unknown[] = [];
      const toolInvocations: unknown[] = [];
      const instanceId = ProviderInstanceId.make("deepseek");
      const client = HttpClient.make((request) => {
        const body =
          request.body._tag === "Uint8Array"
            ? JSON.parse(new TextDecoder().decode(request.body.body))
            : undefined;
        const method = request.headers["mcp-method"];
        if (method) {
          expect(request.headers.authorization).toBe("Bearer test-mcp-token");
          if (method === "tools/call") toolInvocations.push(body.params.arguments);
          const result =
            method === "server/discover"
              ? {
                  supportedVersions: ["2026-07-28"],
                  capabilities: { tools: {} },
                  ttlMs: 0,
                  cacheScope: "private",
                }
              : method === "tools/list"
                ? {
                    ttlMs: 0,
                    cacheScope: "private",
                    tools: [
                      {
                        name: "lookup",
                        description: "Look up a fixture",
                        inputSchema: { type: "object", properties: { query: { type: "string" } } },
                      },
                    ],
                  }
                : { resultType: "complete", content: [{ type: "text", text: "fixture result" }] };
          return Effect.succeed(
            makeJsonResponse(request, 200, { jsonrpc: "2.0", id: body.id, result }),
          );
        }
        expect(request.headers.authorization).toBe("Bearer sk-stream");
        capturedBodies.push(body);
        if (capturedBodies.length === 1) {
          return Effect.succeed(
            makeSseResponse(request, [
              'data: {"choices":[{"delta":{"reasoning_content":"Thinking step 1."}}]}\n\n',
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","type":"function","function":{"name":"lookup","arguments":"{\\"query\\":"}}]}}]}\n\n',
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"test\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
              "data: [DONE]\n\n",
            ]),
          );
        }
        return Effect.succeed(
          makeSseResponse(request, [
            `data: ${JSON.stringify({
              model: "deepseek-reasoner",
              choices: [{ delta: { content: "Hello " }, finish_reason: null }],
            })}\n\n`,
            `data: ${JSON.stringify({
              model: "deepseek-reasoner",
              choices: [{ delta: { content: "from DeepSeek!" }, finish_reason: "stop" }],
              usage: {
                prompt_tokens: 12,
                completion_tokens: 8,
                total_tokens: 20,
                prompt_cache_hit_tokens: 4,
                completion_tokens_details: { reasoning_tokens: 5 },
              },
            })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        );
      });

      const envLayer = Layer.mergeAll(
        Layer.succeed(HttpClient.HttpClient, client),
        IdAllocator.layer,
      );

      const now = yield* DateTime.now;
      const appThread = makeMockAppThread(now);
      const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
      yield* mcpSessions.set({
        environmentId: EnvironmentId.make("test-environment"),
        threadId: appThread.id,
        providerSessionId: "mcp-session",
        providerInstanceId: instanceId,
        endpoint: "http://localhost/mcp",
        authorizationHeader: "Bearer test-mcp-token",
        browserToolsAvailable: false,
      });
      const adapter = yield* DeepSeekAdapterV2Driver.create({
        instanceId,
        displayName: "DeepSeek",
        accentColor: undefined,
        environment: [],
        enabled: true,
        config: decodeSettings({ apiKey: "sk-stream" }),
      }).pipe(Effect.provide(envLayer));

      const session = yield* adapter.openSession({
        threadId: appThread.id,
        providerSessionId: ProviderSessionId.make("session-1"),
        modelSelection: appThread.modelSelection,
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp",
        },
      });

      const providerThread = yield* session.ensureThread({
        threadId: appThread.id,
        modelSelection: appThread.modelSelection,
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp",
        },
      });
      expect(providerThread.nativeThreadRef).not.toBeNull();
      expect((yield* session.resumeThread({ providerThread, threadId: appThread.id })).id).toBe(
        providerThread.id,
      );
      const staleResume = yield* Effect.exit(
        session.resumeThread({
          providerThread: {
            ...providerThread,
            id: ProviderThreadId.make("deepseek-stale-thread"),
          },
          threadId: appThread.id,
        }),
      );
      expect(staleResume._tag).toBe("Failure");

      yield* session.injectHistory!({
        providerThread,
        context: "",
        messages: [
          {
            threadId: appThread.id,
            runId: null,
            itemId: TurnItemId.make("hist-1"),
            providerThreadId: null,
            status: "completed",
            kind: "user_message",
            role: "user",
            text: "Earlier question",
          },
          {
            threadId: appThread.id,
            runId: null,
            itemId: TurnItemId.make("hist-2"),
            providerThreadId: null,
            status: "completed",
            kind: "assistant_message",
            role: "assistant",
            text: "Earlier answer",
          },
        ],
      });

      const eventsFiber = yield* session.events.pipe(
        Stream.takeUntil((event) => event.type === "turn.terminal"),
        Stream.runCollect,
        Effect.forkChild,
      );

      yield* session.startTurn({
        appThread,
        threadId: appThread.id,
        runId: RunId.make("run-1"),
        runOrdinal: 1,
        providerTurnOrdinal: 1,
        attemptId: RunAttemptId.make("attempt-1"),
        rootNodeId: NodeId.make("node-root-1"),
        providerThread,
        message: {
          messageId: MessageId.make("msg-1"),
          text: "Say hello",
          attachments: [],
          createdBy: "user",
          creationSource: "web",
        },
        modelSelection: appThread.modelSelection,
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp",
        },
      });

      const events = Array.from(yield* Fiber.join(eventsFiber));

      const reasoningItems = events.filter(
        (e) => e.type === "turn_item.updated" && e.turnItem.type === "reasoning",
      );
      const assistantMessages = events.filter((e) => e.type === "message.updated");
      const terminal = events.find((e) => e.type === "turn.terminal");
      const completedTurn = events.find(
        (e) => e.type === "provider_turn.updated" && e.providerTurn.status === "completed",
      );

      expect(reasoningItems.length).toBeGreaterThan(0);
      const lastReasoning = reasoningItems.at(-1);
      expect(
        lastReasoning?.type === "turn_item.updated" && lastReasoning.turnItem.type === "reasoning"
          ? lastReasoning.turnItem.text
          : "",
      ).toBe("Thinking step 1.");

      const lastMessage = assistantMessages.at(-1);
      expect(lastMessage?.type === "message.updated" ? lastMessage.message.text : "").toBe(
        "Hello from DeepSeek!",
      );
      expect(lastMessage?.type === "message.updated" ? lastMessage.message.streaming : true).toBe(
        false,
      );

      expect(
        completedTurn?.type === "provider_turn.updated"
          ? completedTurn.providerTurn.tokenUsage?.inputTokens
          : undefined,
      ).toBe(12);
      expect(
        completedTurn?.type === "provider_turn.updated"
          ? completedTurn.providerTurn.tokenUsage?.reasoningOutputTokens
          : undefined,
      ).toBe(5);
      expect(
        completedTurn?.type === "provider_turn.updated"
          ? completedTurn.providerTurn.turnTokenUsage
          : undefined,
      ).toMatchObject({
        usageScope: "main_agent",
        usageStatus: "complete",
        inputTokens: 12,
        outputTokens: 8,
        reasoningTokens: 5,
        hasSubagents: false,
      });
      expect(terminal?.type === "turn.terminal" ? terminal.status : undefined).toBe("completed");

      expect(toolInvocations).toEqual([{ query: "test" }]);
      expect(
        events.flatMap((event) =>
          event.type === "turn_item.updated" && event.turnItem.type === "dynamic_tool"
            ? [event.turnItem.status]
            : [],
        ),
      ).toEqual(["running", "completed"]);
      expect(capturedBodies).toHaveLength(2);
      expect(capturedBodies[0]).toMatchObject({
        model: "deepseek-reasoner",
        stream: true,
        tools: [{ type: "function", function: { name: "lookup" } }],
        messages: [
          { role: "user", content: "Earlier question" },
          { role: "assistant", content: "Earlier answer" },
          { role: "user", content: "Say hello" },
        ],
      });
      expect(capturedBodies[1]).toMatchObject({
        messages: [
          { role: "user", content: "Earlier question" },
          { role: "assistant", content: "Earlier answer" },
          { role: "user", content: "Say hello" },
          {
            role: "assistant",
            content: null,
            reasoning_content: "Thinking step 1.",
            tool_calls: [
              { id: "call-1", function: { name: "lookup", arguments: '{"query":"test"}' } },
            ],
          },
          {
            role: "tool",
            tool_call_id: "call-1",
            content: expect.stringContaining("fixture result"),
          },
        ],
      });
      const snapshot = yield* session.readThreadSnapshot({ providerThread });
      expect(snapshot.messages.map(({ role, text }) => [role, text])).toEqual([
        ["user", "Earlier question"],
        ["assistant", "Earlier answer"],
        ["user", "Say hello"],
        ["assistant", "Hello from DeepSeek!"],
      ]);
      expect(snapshot.messages[2]?.id).toBe("msg-1");
      expect(snapshot.messages.at(-1)).toEqual(
        lastMessage?.type === "message.updated" && lastMessage.message,
      );
    }).pipe(Effect.scoped, Effect.provide(McpProviderSessions.layer)),
  );

  it.effect("emits failed terminal event on HTTP 401", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) =>
        Effect.succeed(makeJsonResponse(request, 401, { error: { message: "Invalid API key" } })),
      );

      const envLayer = Layer.mergeAll(
        Layer.succeed(HttpClient.HttpClient, client),
        IdAllocator.layer,
        McpProviderSessions.layer,
      );

      const adapter = yield* DeepSeekAdapterV2Driver.create({
        instanceId: ProviderInstanceId.make("deepseek"),
        displayName: "DeepSeek",
        accentColor: undefined,
        environment: [],
        enabled: true,
        config: decodeSettings({ apiKey: "sk-invalid" }),
      }).pipe(Effect.provide(envLayer));

      const now = yield* DateTime.now;
      const appThread = makeMockAppThread(now);
      const session = yield* adapter.openSession({
        threadId: appThread.id,
        providerSessionId: ProviderSessionId.make("session-2"),
        modelSelection: appThread.modelSelection,
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp",
        },
      });

      const providerThread = yield* session.ensureThread({
        threadId: appThread.id,
        modelSelection: appThread.modelSelection,
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp",
        },
      });

      const eventsFiber = yield* session.events.pipe(
        Stream.takeUntil((event) => event.type === "turn.terminal"),
        Stream.runCollect,
        Effect.forkChild,
      );

      yield* session.startTurn({
        appThread,
        threadId: appThread.id,
        runId: RunId.make("run-2"),
        runOrdinal: 1,
        providerTurnOrdinal: 1,
        attemptId: RunAttemptId.make("attempt-2"),
        rootNodeId: NodeId.make("node-root-2"),
        providerThread,
        message: {
          messageId: MessageId.make("msg-2"),
          text: "Hello",
          attachments: [],
          createdBy: "user",
          creationSource: "web",
        },
        modelSelection: appThread.modelSelection,
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp",
        },
      });

      const events = Array.from(yield* Fiber.join(eventsFiber));
      const terminal = events.find((e) => e.type === "turn.terminal");
      expect(terminal?.type === "turn.terminal" ? terminal.status : undefined).toBe("failed");
      expect(
        terminal?.type === "turn.terminal" && terminal.status === "failed"
          ? terminal.failure.class
          : undefined,
      ).toBe("permission_error");
    }).pipe(Effect.scoped),
  );

  it.effect(
    "fails turns with attachments via terminal error without dropping them or blocking follow-ups",
    () =>
      Effect.gen(function* () {
        let apiCalls = 0;
        const httpClient = HttpClient.make((request) => {
          apiCalls += 1;
          return Effect.succeed(makeJsonResponse(request, 200, {}));
        });
        const envLayer = Layer.mergeAll(
          IdAllocator.layer,
          Layer.succeed(HttpClient.HttpClient, httpClient),
          McpProviderSessions.layer,
        );

        const adapter = yield* DeepSeekAdapterV2Driver.create({
          instanceId: ProviderInstanceId.make("deepseek"),
          displayName: "DeepSeek",
          environment: [],
          enabled: true,
          config: decodeSettings({ apiKey: "sk-attach" }),
        }).pipe(Effect.provide(envLayer));

        const now = yield* DateTime.now;
        const appThread = makeMockAppThread(now);
        const session = yield* adapter.openSession({
          threadId: appThread.id,
          providerSessionId: ProviderSessionId.make("session-attach"),
          modelSelection: appThread.modelSelection,
          runtimePolicy: {
            runtimeMode: "full-access",
            interactionMode: "default",
            cwd: "/tmp",
          },
        });
        const providerThread = yield* session.ensureThread({
          threadId: appThread.id,
          modelSelection: appThread.modelSelection,
          runtimePolicy: {
            runtimeMode: "full-access",
            interactionMode: "default",
            cwd: "/tmp",
          },
        });

        const eventsFiber = yield* session.events.pipe(
          Stream.takeUntil((event) => event.type === "turn.terminal"),
          Stream.runCollect,
          Effect.forkChild,
        );

        yield* session.startTurn({
          appThread,
          threadId: appThread.id,
          providerThread,
          runId: RunId.make("run-attach"),
          attemptId: RunAttemptId.make("attempt-attach"),
          rootNodeId: NodeId.make("node-attach"),
          runOrdinal: 1,
          providerTurnOrdinal: 1,
          message: {
            messageId: MessageId.make("msg-attach"),
            text: "Look at this screenshot",
            attachments: [
              {
                type: "image",
                id: "att-1",
                name: "screenshot.png",
                mimeType: "image/png",
                sizeBytes: 123,
              },
            ],
            createdBy: "user",
            creationSource: "web",
          },
          modelSelection: appThread.modelSelection,
          runtimePolicy: {
            runtimeMode: "full-access",
            interactionMode: "default",
            cwd: "/tmp",
          },
        });

        const events = Array.from(yield* Fiber.join(eventsFiber));
        const terminal = events.find((e) => e.type === "turn.terminal");
        expect(terminal?.type === "turn.terminal" ? terminal.status : undefined).toBe("failed");
        expect(
          terminal?.type === "turn.terminal" && terminal.status === "failed"
            ? terminal.failure.message
            : "",
        ).toContain("do not support image or file attachments");
        expect(apiCalls).toBe(0);
      }).pipe(Effect.scoped),
  );
});
