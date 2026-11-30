import { ProviderDriverKind } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as HttpClient from "effect/http/HttpClient";

import {
  buildServerProvider,
  type ServerProviderDraft,
  type ServerProviderPresentation,
} from "@t3tools/provider-core/server/snapshotProbe";
import type { DeepSeekSettings } from "../settings.ts";
import { listDeepSeekModels, resolveDeepSeekConnection } from "./client.ts";
import { buildDeepSeekModels } from "./models.ts";

const DEEPSEEK_DRIVER = ProviderDriverKind.make("deepseek");
const MODELS_PROBE_TIMEOUT = Duration.seconds(10);

export const DEEPSEEK_PRESENTATION: ServerProviderPresentation = {
  displayName: "DeepSeek",
  badgeLabel: "API",
  showInteractionModeToggle: false,
  reportsContextWindow: true,
  supportsConversationRollback: false,
};

export const buildInitialDeepSeekProviderSnapshot = Effect.fn(
  "buildInitialDeepSeekProviderSnapshot",
)(function* (
  settings: DeepSeekSettings,
  environment: NodeJS.ProcessEnv = process.env,
): Effect.fn.Return<ServerProviderDraft> {
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  const connection = resolveDeepSeekConnection(settings, environment);
  const models = buildDeepSeekModels([], settings.customModels);

  if (!settings.enabled) {
    return buildServerProvider({
      driver: DEEPSEEK_DRIVER,
      presentation: DEEPSEEK_PRESENTATION,
      enabled: false,
      checkedAt,
      models,
      probe: {
        installed: true,
        version: null,
        status: "warning",
        auth: { status: "unknown" },
        message: "DeepSeek is disabled in settings.",
      },
    });
  }

  if (!connection.apiKey) {
    return buildServerProvider({
      driver: DEEPSEEK_DRIVER,
      presentation: DEEPSEEK_PRESENTATION,
      enabled: true,
      checkedAt,
      models,
      probe: {
        installed: true,
        version: null,
        status: "warning",
        auth: {
          status: "unauthenticated",
          type: "apiKey",
          label: "API key required",
        },
        message: "Add a DeepSeek API key in provider settings or set DEEPSEEK_API_KEY.",
      },
    });
  }

  return buildServerProvider({
    driver: DEEPSEEK_DRIVER,
    presentation: DEEPSEEK_PRESENTATION,
    enabled: true,
    checkedAt,
    models,
    probe: {
      installed: true,
      version: null,
      status: "ready",
      auth: {
        status: "authenticated",
        type: "apiKey",
        label: "API key",
      },
    },
  });
});

export const checkDeepSeekProviderStatus = Effect.fn("checkDeepSeekProviderStatus")(function* (
  settings: DeepSeekSettings,
  environment: NodeJS.ProcessEnv = process.env,
): Effect.fn.Return<ServerProviderDraft, never, HttpClient.HttpClient> {
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  const connection = resolveDeepSeekConnection(settings, environment);
  const fallbackModels = buildDeepSeekModels([], settings.customModels);

  if (!settings.enabled) {
    return buildServerProvider({
      driver: DEEPSEEK_DRIVER,
      presentation: DEEPSEEK_PRESENTATION,
      enabled: false,
      checkedAt,
      models: fallbackModels,
      probe: {
        installed: true,
        version: null,
        status: "warning",
        auth: { status: "unknown" },
        message: "DeepSeek is disabled in settings.",
      },
    });
  }

  if (!connection.apiKey) {
    return buildServerProvider({
      driver: DEEPSEEK_DRIVER,
      presentation: DEEPSEEK_PRESENTATION,
      enabled: true,
      checkedAt,
      models: fallbackModels,
      probe: {
        installed: true,
        version: null,
        status: "warning",
        auth: {
          status: "unauthenticated",
          type: "apiKey",
          label: "API key required",
        },
        message: "Add a DeepSeek API key in provider settings or set DEEPSEEK_API_KEY.",
      },
    });
  }

  const probeOutcome = yield* listDeepSeekModels(connection).pipe(
    Effect.timeoutOption(MODELS_PROBE_TIMEOUT),
    Effect.result,
  );

  if (probeOutcome._tag === "Failure") {
    const error = probeOutcome.failure;
    const isAuthError = error.status === 401 || error.status === 403;
    return buildServerProvider({
      driver: DEEPSEEK_DRIVER,
      presentation: DEEPSEEK_PRESENTATION,
      enabled: true,
      checkedAt,
      models: fallbackModels,
      probe: {
        installed: true,
        version: null,
        status: isAuthError ? "error" : "warning",
        auth: {
          status: isAuthError ? "unauthenticated" : "unknown",
          type: "apiKey",
          label: isAuthError ? "Invalid API key" : "API key",
        },
        message: error.detail,
      },
    });
  }

  if (Option.isNone(probeOutcome.success)) {
    return buildServerProvider({
      driver: DEEPSEEK_DRIVER,
      presentation: DEEPSEEK_PRESENTATION,
      enabled: true,
      checkedAt,
      models: fallbackModels,
      probe: {
        installed: true,
        version: null,
        status: "warning",
        auth: {
          status: "unknown",
          type: "apiKey",
          label: "API key",
        },
        message: "Timed out while checking the DeepSeek API.",
      },
    });
  }

  const models = buildDeepSeekModels(probeOutcome.success.value, settings.customModels);
  return buildServerProvider({
    driver: DEEPSEEK_DRIVER,
    presentation: DEEPSEEK_PRESENTATION,
    enabled: true,
    checkedAt,
    models,
    probe: {
      installed: true,
      version: null,
      status: "ready",
      auth: {
        status: "authenticated",
        type: "apiKey",
        label: "API key",
      },
    },
  });
});
