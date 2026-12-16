import {
  ProviderDriverKind,
  type ModelSelection,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2ExecutionNode,
  type OrchestrationV2ProviderCapabilities,
  type OrchestrationV2ProviderFailure,
  type OrchestrationV2ProviderRef,
  type OrchestrationV2ProviderSession,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2ProviderTurnTokenUsage,
  type ProviderThreadId,
  type TurnTokenUsage,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { McpClient, McpProtocol } from "effect/ai";
import * as HttpClient from "effect/http/HttpClient";

import {
  type ProviderAdapterDriver,
  type ProviderAdapterDriverCreateInput,
} from "@t3tools/provider-core/server/adapterDriver";
import { makeProviderFailure } from "@t3tools/provider-core/server/failure";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { turnScopedSelectionTransition } from "@t3tools/provider-core/server/selectionTransition";
import { DeepSeekSettings } from "../settings.ts";
import {
  DeepSeekApiError,
  resolveDeepSeekConnection,
  streamDeepSeekChat,
  type DeepSeekChatMessage,
  type DeepSeekToolCall,
  type DeepSeekUsage,
} from "./client.ts";
import { DEFAULT_DEEPSEEK_MODEL, getDeepSeekModelContextWindow } from "./models.ts";

export const DEEPSEEK_PROVIDER = ProviderDriverKind.make("deepseek");
const DEFAULT_DEEPSEEK_SETTINGS = Schema.decodeSync(DeepSeekSettings)({});
const STREAM_FLUSH_INTERVAL_MS = 50;
const MAX_TOOL_ROUNDS = 8;
const decodeToolArguments = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
);
const encodeToolResult = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

export type DeepSeekAdapterV2DriverEnv =
  | HttpClient.HttpClient
  | IdAllocator.IdAllocatorV2
  | McpProviderSessions.McpProviderSessions;

const DeepSeekProviderCapabilitiesV2 = {
  runtimePolicy: { enforcement: "client-boundary" },
  sessions: {
    supportsMultipleProviderThreadsPerSession: true,
    supportsModelSwitchInSession: true,
    supportsProviderSwitchingViaHandoff: true,
    supportsRuntimeModeSwitchInSession: true,
    pendingRequestsSurviveRestart: false,
  },
  threads: {
    canCreateEmptyThread: true,
    canReadThreadSnapshot: true,
    canRollbackThread: false,
    canForkThread: false,
    canForkFromTurn: false,
    canForkFromSubagentThread: false,
    exposesNativeThreadId: false,
  },
  turns: {
    exposesNativeTurnId: false,
    emitsTurnStarted: true,
    emitsTurnCompleted: true,
    supportsInterrupt: true,
    supportsNativeResume: false,
    supportsActiveSteering: false,
    supportsSteeringByInterruptRestart: false,
    supportsQueuedMessages: false,
    terminalStatusQuality: "strong",
  },
  streaming: {
    streamsAssistantText: true,
    streamsReasoning: true,
    streamsToolOutput: false,
    streamsPlanText: false,
    emitsMessageCompleted: true,
  },
  tools: {
    exposesToolItemIds: true,
    emitsToolStarted: true,
    emitsToolCompleted: true,
    emitsToolOutput: true,
    supportsMcpTools: true,
    supportsDynamicToolCallbacks: false,
  },
  approvals: {
    supportsCommandApproval: false,
    supportsFileReadApproval: false,
    supportsFileChangeApproval: false,
    supportsApplyPatchApproval: false,
    approvalsHaveNativeRequestIds: false,
    approvalCallbacksAreLiveOnly: false,
    approvalsCanOriginateFromSubagents: false,
  },
  planning: {
    emitsPlanUpdated: false,
    emitsTodoList: false,
    emitsProposedPlan: false,
    supportsStructuredQuestions: false,
    planDeltasHaveItemIds: false,
  },
  subagents: {
    supportsSubagents: false,
    exposesSubagentThreadIds: false,
    emitsSubagentLifecycle: false,
    canWaitForSubagents: false,
    canCloseSubagents: false,
    canForkSubagentThread: false,
  },
  context: {
    acceptsSystemContext: true,
    acceptsDeveloperContext: false,
    acceptsSyntheticUserContext: true,
    canGenerateSummaries: false,
    canConsumeHandoffSummaries: true,
    supportsDeltaHandoff: true,
    supportsFullThreadHandoff: true,
    maxRecommendedHandoffChars: 64_000,
  },
  checkpointing: {
    appCanCheckpointFilesystem: false,
    supportsNestedCheckpointScopes: false,
    providerCanRollbackConversation: false,
    providerRollbackReturnsSnapshot: false,
    providerCanReadConversationSnapshot: false,
  },
  identity: {
    nativeThreadIds: "none",
    nativeTurnIds: "none",
    nativeItemIds: "weak",
    nativeRequestIds: "none",
  },
} as const satisfies OrchestrationV2ProviderCapabilities;

interface DeepSeekThreadState {
  providerThread: OrchestrationV2ProviderThread;
  history: DeepSeekChatMessage[];
  messages: Map<OrchestrationV2ConversationMessage["id"], OrchestrationV2ConversationMessage>;
  activeTurn: ActiveDeepSeekTurn | null;
}

interface ActiveDeepSeekTurn {
  readonly turnInput: ProviderAdapter.ProviderAdapterV2TurnInput;
  readonly providerTurn: OrchestrationV2ProviderTurn;
  readonly itemOrdinals: Map<string, number>;
  nextOrdinal: number;
  interrupted: boolean;
  fiber: Fiber.Fiber<void, never> | null;
}

function providerRef(nativeId: string): OrchestrationV2ProviderRef {
  return {
    driver: DEEPSEEK_PROVIDER,
    nativeId,
    strength: "weak",
  };
}

function resolveDeepSeekModel(modelSelection: ModelSelection): string {
  const slug = modelSelection.model.trim();
  return slug.length > 0 && slug !== "default" ? slug : DEFAULT_DEEPSEEK_MODEL;
}

function toTokenUsage(
  usage: DeepSeekUsage | undefined,
  model: string,
  updatedAt: DateTime.Utc,
): OrchestrationV2ProviderTurnTokenUsage | undefined {
  if (!usage) return undefined;
  return {
    usedTokens: usage.promptTokens,
    maxTokens: getDeepSeekModelContextWindow(model),
    inputTokens: usage.promptTokens,
    outputTokens: usage.completionTokens,
    ...(usage.cachedPromptTokens !== undefined
      ? { cachedInputTokens: usage.cachedPromptTokens }
      : {}),
    ...(usage.reasoningTokens !== undefined
      ? { reasoningOutputTokens: usage.reasoningTokens }
      : {}),
    updatedAt: DateTime.formatIso(updatedAt),
  };
}

function toTurnTokenUsage(
  usage: DeepSeekUsage | undefined,
  model: string,
): TurnTokenUsage | undefined {
  if (!usage) return undefined;
  return {
    usageScope: "main_agent",
    usageStatus: "complete",
    inputTokens: usage.promptTokens,
    outputTokens: usage.completionTokens,
    ...(usage.cachedPromptTokens !== undefined
      ? { cachedInputTokens: usage.cachedPromptTokens }
      : {}),
    ...(usage.reasoningTokens !== undefined ? { reasoningTokens: usage.reasoningTokens } : {}),
    hasSubagents: false,
    models: [model],
  };
}

function addUsage(total: DeepSeekUsage | undefined, current: DeepSeekUsage): DeepSeekUsage {
  if (!total) return current;
  return {
    promptTokens: total.promptTokens + current.promptTokens,
    completionTokens: total.completionTokens + current.completionTokens,
    totalTokens: total.totalTokens + current.totalTokens,
    ...(total.cachedPromptTokens !== undefined || current.cachedPromptTokens !== undefined
      ? { cachedPromptTokens: (total.cachedPromptTokens ?? 0) + (current.cachedPromptTokens ?? 0) }
      : {}),
    ...(total.reasoningTokens !== undefined || current.reasoningTokens !== undefined
      ? { reasoningTokens: (total.reasoningTokens ?? 0) + (current.reasoningTokens ?? 0) }
      : {}),
  };
}

function toProviderFailure(error: DeepSeekApiError): OrchestrationV2ProviderFailure {
  const isAuth = error.status === 401 || error.status === 403;
  const isRateLimit = error.status === 429;
  const isTransport = error.status === undefined;
  return makeProviderFailure({
    class: isAuth
      ? "permission_error"
      : isRateLimit
        ? "usage_limit"
        : isTransport
          ? "transport_error"
          : "provider_error",
    ...(error.code ? { code: error.code } : {}),
    message: error.detail,
    retryable: isRateLimit || isTransport || (error.status !== undefined && error.status >= 500),
    cause: error,
  });
}

const makeDeepSeekAdapterV2 = Effect.fn("DeepSeekAdapterV2.create")(function* (
  input: ProviderAdapterDriverCreateInput<DeepSeekSettings>,
): Effect.fn.Return<
  ProviderAdapter.ProviderAdapterV2["Service"],
  never,
  DeepSeekAdapterV2DriverEnv
> {
  const httpClient = yield* HttpClient.HttpClient;
  const idAllocator = yield* IdAllocator.IdAllocatorV2;
  const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
  const processEnv = yield* mergeProviderInstanceEnvironment(input.environment);
  const settings = { ...DEFAULT_DEEPSEEK_SETTINGS, ...input.config, enabled: input.enabled };

  const getCapabilities: ProviderAdapter.ProviderAdapterV2["Service"]["getCapabilities"] = () =>
    Effect.succeed(DeepSeekProviderCapabilitiesV2);

  const planSelectionTransition: ProviderAdapter.ProviderAdapterV2["Service"]["planSelectionTransition"] =
    () => Effect.succeed(turnScopedSelectionTransition());

  const openSession: ProviderAdapter.ProviderAdapterV2["Service"]["openSession"] = Effect.fn(
    "DeepSeekAdapterV2.openSession",
  )(function* (openInput: ProviderAdapter.ProviderAdapterV2OpenSessionInput) {
    const scope = yield* Effect.scope;
    const eventsQueue = yield* Queue.unbounded<
      ProviderAdapter.ProviderAdapterV2Event,
      ProviderAdapter.ProviderAdapterV2Error | Cause.Done
    >();
    const now = yield* DateTime.now;
    let providerSession: OrchestrationV2ProviderSession = {
      id: openInput.providerSessionId,
      driver: DEEPSEEK_PROVIDER,
      providerInstanceId: input.instanceId,
      status: "ready",
      cwd: openInput.runtimePolicy.cwd ?? "",
      model: resolveDeepSeekModel(openInput.modelSelection),
      capabilities: DeepSeekProviderCapabilitiesV2,
      extensionStatuses: [],
      createdAt: now,
      updatedAt: now,
      lastError: null,
    };

    const threads = new Map<ProviderThreadId, DeepSeekThreadState>();

    const emit = (event: ProviderAdapter.ProviderAdapterV2Event) =>
      Queue.offer(eventsQueue, event).pipe(Effect.asVoid);

    const updateSession = Effect.fn("DeepSeekAdapterV2.updateSession")(function* (
      status: OrchestrationV2ProviderSession["status"],
      lastError: string | null = null,
    ) {
      const updatedAt = yield* DateTime.now;
      providerSession = {
        ...providerSession,
        status,
        lastError,
        updatedAt,
      };
      yield* emit({
        type: "provider_session.updated",
        driver: DEEPSEEK_PROVIDER,
        providerSession,
      });
    });

    const updateThread = Effect.fn("DeepSeekAdapterV2.updateThread")(function* (
      state: DeepSeekThreadState,
      patch: Partial<OrchestrationV2ProviderThread>,
    ) {
      const updatedAt = yield* DateTime.now;
      state.providerThread = {
        ...state.providerThread,
        ...patch,
        updatedAt,
      };
      yield* emit({
        type: "provider_thread.updated",
        driver: DEEPSEEK_PROVIDER,
        providerThread: state.providerThread,
      });
    });

    const itemOrdinal = (turn: ActiveDeepSeekTurn, nativeItemId: string): number => {
      const existing = turn.itemOrdinals.get(nativeItemId);
      if (existing !== undefined) return existing;
      const assigned = turn.nextOrdinal++;
      turn.itemOrdinals.set(nativeItemId, assigned);
      return assigned;
    };

    const baseItemFields = (
      turn: ActiveDeepSeekTurn,
      nativeItemId: string,
      startedAt: DateTime.Utc,
      updatedAt: DateTime.Utc,
    ) => ({
      id: idAllocator.derive.turnItemFromProviderItem({
        driver: DEEPSEEK_PROVIDER,
        nativeItemId,
      }),
      threadId: turn.turnInput.threadId,
      runId: turn.turnInput.runId,
      nodeId: idAllocator.derive.nodeFromProviderItem({
        driver: DEEPSEEK_PROVIDER,
        nativeItemId,
      }),
      providerThreadId: turn.turnInput.providerThread.id,
      providerTurnId: turn.providerTurn.id,
      nativeItemRef: providerRef(nativeItemId),
      parentItemId: null,
      ordinal: itemOrdinal(turn, nativeItemId),
      startedAt,
      updatedAt,
    });

    const emitItemNode = (
      turn: ActiveDeepSeekTurn,
      nativeItemId: string,
      kind: OrchestrationV2ExecutionNode["kind"],
      status: OrchestrationV2ExecutionNode["status"],
      startedAt: DateTime.Utc,
      completedAt: DateTime.Utc | null,
    ) =>
      emit({
        type: "node.updated",
        driver: DEEPSEEK_PROVIDER,
        node: {
          id: idAllocator.derive.nodeFromProviderItem({
            driver: DEEPSEEK_PROVIDER,
            nativeItemId,
          }),
          threadId: turn.turnInput.threadId,
          runId: turn.turnInput.runId,
          parentNodeId: turn.turnInput.rootNodeId,
          rootNodeId: turn.turnInput.rootNodeId,
          kind,
          status,
          countsForRun: false,
          providerThreadId: turn.turnInput.providerThread.id,
          providerTurnId: turn.providerTurn.id,
          nativeItemRef: providerRef(nativeItemId),
          runtimeRequestId: null,
          checkpointScopeId: null,
          startedAt,
          completedAt,
        },
      });

    const events = Stream.fromQueue(eventsQueue);

    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        for (const state of threads.values()) {
          if (state.activeTurn?.fiber) {
            yield* Fiber.interrupt(state.activeTurn.fiber).pipe(Effect.ignore);
          }
        }
        yield* Queue.end(eventsQueue).pipe(Effect.ignore);
      }),
    );

    const ensureThread: ProviderAdapter.ProviderAdapterV2SessionRuntime["ensureThread"] = Effect.fn(
      "DeepSeekAdapterV2.ensureThread",
    )(function* (ensureInput) {
      if (ensureInput.existingProviderThread && !ensureInput.forceNewNativeThread) {
        const existing = threads.get(ensureInput.existingProviderThread.id);
        if (existing) {
          return existing.providerThread;
        }
        const restored: DeepSeekThreadState = {
          providerThread: ensureInput.existingProviderThread,
          history: [],
          messages: new Map(),
          activeTurn: null,
        };
        threads.set(restored.providerThread.id, restored);
        return restored.providerThread;
      }

      const createdAt = yield* DateTime.now;
      const syntheticThreadId = `${openInput.providerSessionId}:thread:${ensureInput.threadId}:${threads.size + 1}`;
      const providerThreadId = idAllocator.derive.providerThread({
        driver: DEEPSEEK_PROVIDER,
        nativeThreadId: syntheticThreadId,
      });
      const providerThread: OrchestrationV2ProviderThread = {
        id: providerThreadId,
        driver: DEEPSEEK_PROVIDER,
        providerInstanceId: input.instanceId,
        providerSessionId: ensureInput.providerSessionId ?? openInput.providerSessionId,
        appThreadId: ensureInput.threadId,
        ownerNodeId: null,
        nativeThreadRef: providerRef(syntheticThreadId),
        nativeConversationHeadRef: null,
        status: "idle",
        firstRunOrdinal: null,
        lastRunOrdinal: null,
        handoffIds: [],
        forkedFrom: null,
        pendingBackgroundTasks: [],
        createdAt,
        updatedAt: createdAt,
      };
      threads.set(providerThreadId, {
        providerThread,
        history: [],
        messages: new Map(),
        activeTurn: null,
      });
      yield* emit({
        type: "provider_thread.updated",
        driver: DEEPSEEK_PROVIDER,
        providerThread,
      });
      return providerThread;
    });

    const resumeThread: ProviderAdapter.ProviderAdapterV2SessionRuntime["resumeThread"] = (
      resumeInput,
    ) => {
      const existing = threads.get(resumeInput.providerThread.id);
      if (existing) {
        return Effect.succeed(existing.providerThread);
      }
      return Effect.fail(
        new ProviderAdapter.ProviderAdapterResumeThreadError({
          driver: DEEPSEEK_PROVIDER,
          providerSessionId: openInput.providerSessionId,
          providerThreadId: resumeInput.providerThread.id,
          cause:
            "DeepSeek in-memory conversation state is no longer active; recover history in a fresh thread.",
        }),
      );
    };

    const injectHistory: NonNullable<
      ProviderAdapter.ProviderAdapterV2SessionRuntime["injectHistory"]
    > = Effect.fn("DeepSeekAdapterV2.injectHistory")(function* (historyInput) {
      let state = threads.get(historyInput.providerThread.id);
      if (!state) {
        state = {
          providerThread: historyInput.providerThread,
          history: [],
          messages: new Map(),
          activeTurn: null,
        };
        threads.set(historyInput.providerThread.id, state);
      }
      const injected: DeepSeekChatMessage[] = [];
      const now = yield* DateTime.now;
      state.messages.clear();
      for (const message of historyInput.messages) {
        const text = message.text.trim();
        if (!text) continue;
        if (message.role === "user" || message.role === "assistant") {
          injected.push({ role: message.role, content: text });
          const id = idAllocator.derive.messageFromProviderItem({
            driver: DEEPSEEK_PROVIDER,
            nativeItemId: `history:${state.providerThread.id}:${message.itemId}`,
          });
          state.messages.set(id, {
            id,
            threadId: state.providerThread.appThreadId ?? message.threadId,
            runId: message.runId,
            nodeId: null,
            role: message.role,
            text: message.text,
            attachments: [],
            streaming: false,
            createdBy: message.role === "user" ? "user" : "agent",
            creationSource: "provider",
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      if (injected.length === 0 && historyInput.context.trim().length > 0) {
        injected.push({ role: "system", content: historyInput.context.trim() });
      }
      state.history = injected;
      return true;
    });

    const startTurn: ProviderAdapter.ProviderAdapterV2SessionRuntime["startTurn"] = Effect.fn(
      "DeepSeekAdapterV2.startTurn",
    )(function* (turnInput) {
      let state = threads.get(turnInput.providerThread.id);
      if (!state) {
        state = {
          providerThread: turnInput.providerThread,
          history: [],
          messages: new Map(),
          activeTurn: null,
        };
        threads.set(turnInput.providerThread.id, state);
      }

      if (state.activeTurn !== null) {
        return yield* new ProviderAdapter.ProviderAdapterTurnStartError({
          driver: DEEPSEEK_PROVIDER,
          threadId: turnInput.threadId,
          providerThreadId: turnInput.providerThread.id,
          runId: turnInput.runId,
          cause: new Error("DeepSeek thread already has an active turn."),
        });
      }

      const startedAt = yield* DateTime.now;
      const syntheticNativeTurnId = `${state.providerThread.id}:attempt:${turnInput.attemptId}`;
      const providerTurnId = idAllocator.derive.providerTurn({
        driver: DEEPSEEK_PROVIDER,
        nativeTurnId: syntheticNativeTurnId,
      });
      const model = resolveDeepSeekModel(turnInput.modelSelection);
      const providerTurn: OrchestrationV2ProviderTurn = {
        id: providerTurnId,
        providerThreadId: turnInput.providerThread.id,
        nodeId: turnInput.rootNodeId,
        runAttemptId: turnInput.attemptId,
        nativeTurnRef: providerRef(syntheticNativeTurnId),
        ordinal: turnInput.providerTurnOrdinal,
        status: "running",
        model,
        startedAt,
        completedAt: null,
      };

      const activeTurn: ActiveDeepSeekTurn = {
        turnInput,
        providerTurn,
        itemOrdinals: new Map(),
        nextOrdinal: 1,
        interrupted: false,
        fiber: null,
      };
      state.activeTurn = activeTurn;

      yield* updateSession("running");
      yield* updateThread(state, { status: "active" });
      yield* emit({
        type: "provider_turn.updated",
        driver: DEEPSEEK_PROVIDER,
        threadId: turnInput.threadId,
        providerTurn,
      });

      const userText = turnInput.message.text;
      const { messageId, ...userMessage } = turnInput.message;
      state.messages.set(messageId, {
        ...userMessage,
        id: messageId,
        threadId: turnInput.threadId,
        runId: turnInput.runId,
        nodeId: turnInput.rootNodeId,
        role: "user",
        text: userText.slice(turnInput.inlineContextLength ?? 0),
        streaming: false,
        createdAt: startedAt,
        updatedAt: startedAt,
      });
      const systemParts = (turnInput.appContext ?? [])
        .map((entry) => entry.text.trim())
        .filter((text) => text.length > 0);

      const messages: DeepSeekChatMessage[] = [
        ...(systemParts.length > 0
          ? [{ role: "system" as const, content: systemParts.join("\n\n") }]
          : []),
        ...state.history,
        { role: "user", content: userText },
      ];

      const connection = resolveDeepSeekConnection(settings, processEnv);

      const runTurnFiber = Effect.gen(function* () {
        const reasoningNativeId = `reasoning:${providerTurnId}`;
        const assistantNativeId = `assistant:${providerTurnId}`;
        const assistantMessageId = idAllocator.derive.messageFromProviderItem({
          driver: DEEPSEEK_PROVIDER,
          nativeItemId: assistantNativeId,
        });

        let reasoningText = "";
        let reasoningStartedAt: DateTime.Utc | null = null;
        let reasoningCompleted = false;
        let assistantText = "";
        let assistantStartedAt: DateTime.Utc | null = null;
        let reportedModel = model;
        let lastUsage: DeepSeekUsage | undefined;
        let totalUsage: DeepSeekUsage | undefined;
        let lastFlushMs = 0;

        const emitReasoning = Effect.fnUntraced(function* (streaming: boolean) {
          if (reasoningStartedAt === null) return;
          const emittedAt = yield* DateTime.now;
          const base = baseItemFields(activeTurn, reasoningNativeId, reasoningStartedAt, emittedAt);
          yield* emitItemNode(
            activeTurn,
            reasoningNativeId,
            "reasoning",
            streaming ? "running" : "completed",
            reasoningStartedAt,
            streaming ? null : emittedAt,
          );
          yield* emit({
            type: "turn_item.updated",
            driver: DEEPSEEK_PROVIDER,
            turnItem: {
              ...base,
              status: streaming ? "running" : "completed",
              title: null,
              completedAt: streaming ? null : emittedAt,
              type: "reasoning",
              text: reasoningText,
              streaming,
            },
          });
        });

        const emitAssistant = Effect.fnUntraced(function* (streaming: boolean) {
          if (assistantStartedAt === null) return;
          const emittedAt = yield* DateTime.now;
          const base = baseItemFields(activeTurn, assistantNativeId, assistantStartedAt, emittedAt);
          yield* emitItemNode(
            activeTurn,
            assistantNativeId,
            "assistant_message",
            streaming ? "running" : "completed",
            assistantStartedAt,
            streaming ? null : emittedAt,
          );
          yield* emit({
            type: "turn_item.updated",
            driver: DEEPSEEK_PROVIDER,
            turnItem: {
              ...base,
              status: streaming ? "running" : "completed",
              title: null,
              completedAt: streaming ? null : emittedAt,
              type: "assistant_message",
              messageId: assistantMessageId,
              text: assistantText,
              streaming,
            },
          });
          const message = {
            id: assistantMessageId,
            threadId: turnInput.threadId,
            runId: turnInput.runId,
            nodeId: idAllocator.derive.nodeFromProviderItem({
              driver: DEEPSEEK_PROVIDER,
              nativeItemId: assistantNativeId,
            }),
            role: "assistant",
            text: assistantText,
            attachments: [],
            streaming,
            createdBy: "agent",
            creationSource: "provider",
            createdAt: assistantStartedAt,
            updatedAt: emittedAt,
          } satisfies OrchestrationV2ConversationMessage;
          state.messages.set(message.id, message);
          yield* emit({
            type: "message.updated",
            driver: DEEPSEEK_PROVIDER,
            message,
          });
        });

        const finishTurn = Effect.fn("DeepSeekAdapterV2.finishTurn")(function* (
          failure: OrchestrationV2ProviderFailure | null,
        ) {
          const completedAt = yield* DateTime.now;
          if (reasoningStartedAt !== null && !reasoningCompleted) {
            reasoningCompleted = true;
            yield* emitReasoning(false);
          }
          if (assistantStartedAt !== null) {
            yield* emitAssistant(false);
          }

          const interrupted = activeTurn.interrupted;
          if (!interrupted && failure === null) {
            state.history.push({ role: "user", content: userText });
            if (assistantText.length > 0) {
              state.history.push({ role: "assistant", content: assistantText });
            }
          }

          const tokenUsage = toTokenUsage(lastUsage, reportedModel, completedAt);
          const turnTokenUsage = toTurnTokenUsage(totalUsage ?? lastUsage, reportedModel);
          const finalStatus = interrupted
            ? "interrupted"
            : failure !== null
              ? "failed"
              : "completed";

          yield* emit({
            type: "provider_turn.updated",
            driver: DEEPSEEK_PROVIDER,
            threadId: turnInput.threadId,
            providerTurn: {
              ...providerTurn,
              status: finalStatus,
              model: reportedModel,
              completedAt,
              ...(tokenUsage ? { tokenUsage } : {}),
              ...(turnTokenUsage ? { turnTokenUsage } : {}),
            },
          });
          yield* updateThread(state, { status: "idle" });
          yield* updateSession(failure !== null ? "error" : "ready", failure?.message ?? null);

          if (state.activeTurn === activeTurn) {
            state.activeTurn = null;
          }

          if (failure !== null && !interrupted) {
            const failureItemId = `terminal-failure:${providerTurnId}`;
            yield* emit({
              type: "turn_item.updated",
              driver: DEEPSEEK_PROVIDER,
              turnItem: {
                ...baseItemFields(activeTurn, failureItemId, completedAt, completedAt),
                status: "failed",
                title: null,
                completedAt,
                type: "error",
                failure,
              },
            });
            yield* emit({
              type: "turn.terminal",
              driver: DEEPSEEK_PROVIDER,
              providerThreadId: state.providerThread.id,
              providerTurnId,
              runOrdinal: turnInput.runOrdinal,
              failureItemOrdinal: itemOrdinal(activeTurn, failureItemId),
              status: "failed",
              failure,
              threadDisposition: "reusable",
            });
            return;
          }

          yield* emit({
            type: "turn.terminal",
            driver: DEEPSEEK_PROVIDER,
            providerThreadId: state.providerThread.id,
            providerTurnId,
            runOrdinal: turnInput.runOrdinal,
            status: interrupted ? "interrupted" : "completed",
            failure: null,
            threadDisposition: "reusable",
          });
        });

        if (turnInput.message.attachments.length > 0) {
          yield* finishTurn(
            makeProviderFailure({
              class: "provider_error",
              message:
                "DeepSeek API models do not support image or file attachments. Remove the attachment or switch providers.",
              retryable: false,
            }),
          );
          return;
        }

        if (!connection.apiKey) {
          yield* finishTurn(
            makeProviderFailure({
              class: "permission_error",
              message:
                "DeepSeek API key is not configured. Add an API key in provider settings or set DEEPSEEK_API_KEY.",
              retryable: false,
            }),
          );
          return;
        }

        const onDelta = Effect.fnUntraced(function* (
          delta: Parameters<Parameters<typeof streamDeepSeekChat>[0]["onDelta"]>[0],
        ) {
          if (activeTurn.interrupted) return;
          if (delta.model) {
            reportedModel = delta.model;
          }
          if (delta.usage) {
            lastUsage = delta.usage;
          }
          const nowMs = yield* Clock.currentTimeMillis;
          if (delta.reasoningContent) {
            reasoningCompleted = false;
            if (reasoningStartedAt === null) {
              reasoningStartedAt = yield* DateTime.now;
            }
            reasoningText += delta.reasoningContent;
            if (nowMs - lastFlushMs >= STREAM_FLUSH_INTERVAL_MS) {
              lastFlushMs = nowMs;
              yield* emitReasoning(true);
            }
          }
          if (delta.content) {
            if (reasoningStartedAt !== null && !reasoningCompleted) {
              reasoningCompleted = true;
              yield* emitReasoning(false);
            }
            if (assistantStartedAt === null) {
              assistantStartedAt = yield* DateTime.now;
            }
            assistantText += delta.content;
            if (nowMs - lastFlushMs >= STREAM_FLUSH_INTERVAL_MS) {
              lastFlushMs = nowMs;
              yield* emitAssistant(true);
            }
          }
        });

        const runChat = Effect.gen(function* () {
          const config = yield* mcpSessions.read(turnInput.threadId);
          const mcp =
            config?.providerInstanceId === input.instanceId
              ? yield* Effect.gen(function* () {
                  const transport = yield* McpClient.http({
                    url: config.endpoint,
                    protocol: McpProtocol.v2026_07_28,
                    headers: {
                      authorization: config.authorizationHeader,
                    },
                  });
                  const client = yield* McpClient.make({
                    name: "relay-deepseek",
                    version: "1.0.0",
                    timeout: Duration.seconds(5),
                  }).pipe(Effect.provideService(McpClient.Transport, transport));
                  const tools = yield* client.listTools();
                  return { client, tools };
                }).pipe(Effect.orElseSucceed(() => undefined))
              : undefined;
          const tools = new Map(
            mcp?.tools
              .filter(({ name }) => /^[a-zA-Z0-9_-]{1,64}$/u.test(name))
              .map((tool) => [tool.name, tool]),
          );
          const definitions = Array.from(tools.values(), (tool) => ({
            type: "function" as const,
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.inputSchema,
            },
          }));

          for (let round = 0; ; round++) {
            let content = "";
            let reasoning = "";
            let usage: DeepSeekUsage | undefined;
            let finishReason: string | null | undefined;
            const calls = new Map<number, { id: string; name: string; arguments: string }>();

            yield* streamDeepSeekChat({
              connection,
              model,
              messages,
              tools: definitions,
              onDelta: Effect.fnUntraced(function* (delta) {
                content += delta.content ?? "";
                reasoning += delta.reasoningContent ?? "";
                if (delta.finishReason) finishReason = delta.finishReason;
                if (delta.usage) usage = delta.usage;
                for (const part of delta.toolCalls ?? []) {
                  const call = calls.get(part.index) ?? { id: "", name: "", arguments: "" };
                  call.id += part.id ?? "";
                  call.name += part.function?.name ?? "";
                  call.arguments += part.function?.arguments ?? "";
                  calls.set(part.index, call);
                }
                yield* onDelta(delta);
              }),
            });
            if (usage) totalUsage = addUsage(totalUsage, usage);
            if (calls.size === 0 && finishReason !== "tool_calls") return;
            if (calls.size === 0 || finishReason !== "tool_calls") {
              return yield* new DeepSeekApiError({
                detail: "DeepSeek returned an incomplete tool call.",
                status: 200,
              });
            }
            if (round >= MAX_TOOL_ROUNDS) {
              return yield* new DeepSeekApiError({
                detail: "DeepSeek exceeded the tool call round limit.",
                status: 200,
              });
            }
            const toolCalls: DeepSeekToolCall[] = [];
            const ids = new Set<string>();
            for (const [, call] of Array.from(calls.entries()).sort(([a], [b]) => a - b)) {
              if (!call.id || !/^[a-zA-Z0-9_-]{1,64}$/u.test(call.name) || ids.has(call.id)) {
                return yield* new DeepSeekApiError({
                  detail: "DeepSeek returned an invalid tool call.",
                  status: 200,
                });
              }
              ids.add(call.id);
              toolCalls.push({
                id: call.id,
                type: "function",
                function: { name: call.name, arguments: call.arguments },
              });
            }
            messages.push({
              role: "assistant",
              content: content || null,
              ...(reasoning ? { reasoning_content: reasoning } : {}),
              tool_calls: toolCalls,
            });
            for (const call of toolCalls) {
              const tool = tools.get(call.function.name);
              const args = decodeToolArguments(call.function.arguments);
              const nativeId = `tool:${providerTurnId}:${round}:${call.id}`;
              const toolStartedAt = yield* DateTime.now;
              const publishTool = Effect.fnUntraced(function* (
                status: "running" | "completed" | "failed" | "interrupted",
                output?: unknown,
              ) {
                const updatedAt = yield* DateTime.now;
                const completedAt = status === "running" ? null : updatedAt;
                yield* emitItemNode(
                  activeTurn,
                  nativeId,
                  "tool_call",
                  status,
                  toolStartedAt,
                  completedAt,
                );
                yield* emit({
                  type: "turn_item.updated",
                  driver: DEEPSEEK_PROVIDER,
                  turnItem: {
                    ...baseItemFields(activeTurn, nativeId, toolStartedAt, updatedAt),
                    type: "dynamic_tool",
                    title: call.function.name,
                    toolName: call.function.name,
                    input: Option.getOrElse(args, () => call.function.arguments),
                    status,
                    completedAt,
                    ...(output === undefined ? {} : { output }),
                  },
                });
              });
              const result = yield* Effect.uninterruptibleMask((restore) =>
                Effect.gen(function* () {
                  yield* publishTool("running");
                  const result =
                    tool && mcp && Option.isSome(args)
                      ? yield* restore(mcp.client.callTool({ tool, arguments: args.value })).pipe(
                          Effect.onInterrupt(() => publishTool("interrupted")),
                          Effect.orElseSucceed(() => ({
                            isError: true,
                            content: "MCP tool call failed.",
                          })),
                        )
                      : {
                          isError: true,
                          content: !tool
                            ? "Tool is not available."
                            : "Tool arguments must be a JSON object.",
                        };
                  yield* publishTool(result.isError ? "failed" : "completed", result);
                  return result;
                }),
              );
              messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: yield* encodeToolResult(result).pipe(
                  Effect.orElseSucceed(() => "MCP tool result could not be encoded."),
                ),
              });
            }
          }
        });

        const streamResult = yield* runChat.pipe(
          Effect.scoped,
          Effect.provideService(HttpClient.HttpClient, httpClient),
          Effect.onInterrupt(() =>
            Effect.gen(function* () {
              activeTurn.interrupted = true;
              yield* finishTurn(null);
            }),
          ),
          Effect.result,
        );

        if (streamResult._tag === "Failure") {
          yield* finishTurn(toProviderFailure(streamResult.failure));
          return;
        }

        yield* finishTurn(null);
      });

      activeTurn.fiber = yield* Effect.forkIn(runTurnFiber, scope);
    });

    const interruptTurn: ProviderAdapter.ProviderAdapterV2SessionRuntime["interruptTurn"] =
      Effect.fn("DeepSeekAdapterV2.interruptTurn")(function* (interruptInput) {
        const state = threads.get(interruptInput.providerThread.id);
        const activeTurn = state?.activeTurn;
        if (!activeTurn) return;
        activeTurn.interrupted = true;
        if (activeTurn.fiber) {
          yield* Fiber.interrupt(activeTurn.fiber).pipe(
            Effect.timeoutOption(Duration.seconds(5)),
            Effect.asVoid,
          );
        }
      });

    const steerTurn: ProviderAdapter.ProviderAdapterV2SessionRuntime["steerTurn"] = (steerInput) =>
      Effect.fail(
        new ProviderAdapter.ProviderAdapterSteerRunUnsupportedError({
          driver: DEEPSEEK_PROVIDER,
          providerThreadId: steerInput.providerThread.id,
        }),
      );

    const respondToRuntimeRequest: ProviderAdapter.ProviderAdapterV2SessionRuntime["respondToRuntimeRequest"] =
      (requestInput) =>
        Effect.fail(
          new ProviderAdapter.ProviderAdapterRuntimeRequestResponseError({
            driver: DEEPSEEK_PROVIDER,
            requestId: requestInput.requestId,
            cause: new Error("DeepSeek API sessions do not issue interactive runtime requests."),
          }),
        );

    const readThreadSnapshot: ProviderAdapter.ProviderAdapterV2SessionRuntime["readThreadSnapshot"] =
      (readInput) =>
        Effect.sync(() => {
          const state = threads.get(readInput.providerThread.id);
          return {
            providerThread: state?.providerThread ?? readInput.providerThread,
            messages: state ? Array.from(state.messages.values()) : [],
            runtimeRequests: [],
          };
        });

    const rollbackThread: ProviderAdapter.ProviderAdapterV2SessionRuntime["rollbackThread"] = (
      rollbackInput,
    ) =>
      Effect.fail(
        new ProviderAdapter.ProviderAdapterRollbackThreadError({
          driver: DEEPSEEK_PROVIDER,
          providerThreadId: rollbackInput.providerThread.id,
          cause: new Error("DeepSeek API sessions do not support native thread rollback."),
        }),
      );

    const forkThread: ProviderAdapter.ProviderAdapterV2SessionRuntime["forkThread"] = (forkInput) =>
      Effect.fail(
        new ProviderAdapter.ProviderAdapterForkThreadError({
          driver: DEEPSEEK_PROVIDER,
          providerThreadId: forkInput.sourceProviderThread.id,
          cause: new Error("DeepSeek API sessions do not support native thread fork."),
        }),
      );

    return {
      instanceId: input.instanceId,
      driver: DEEPSEEK_PROVIDER,
      providerSessionId: openInput.providerSessionId,
      providerSession,
      canResumeAfterRestart: false,
      events,
      getModelContextWindow: (selection) =>
        getDeepSeekModelContextWindow(resolveDeepSeekModel(selection)),
      ensureThread,
      resumeThread,
      injectHistory,
      startTurn,
      steerTurn,
      interruptTurn,
      respondToRuntimeRequest,
      readThreadSnapshot,
      rollbackThread,
      forkThread,
    } satisfies ProviderAdapter.ProviderAdapterV2SessionRuntime;
  });

  return {
    instanceId: input.instanceId,
    driver: DEEPSEEK_PROVIDER,
    getCapabilities,
    planSelectionTransition,
    openSession,
  } satisfies ProviderAdapter.ProviderAdapterV2["Service"];
});

export const DeepSeekAdapterV2Driver: ProviderAdapterDriver<
  DeepSeekSettings,
  DeepSeekAdapterV2DriverEnv
> = {
  driverKind: DEEPSEEK_PROVIDER,
  configSchema: DeepSeekSettings,
  defaultConfig: () => DEFAULT_DEEPSEEK_SETTINGS,
  create: makeDeepSeekAdapterV2,
};
