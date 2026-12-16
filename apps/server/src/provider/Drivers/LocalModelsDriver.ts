import {
  CodexSettings,
  LocalModelsSettings,
  ProviderDriverKind,
  ProviderSetupError,
  type ServerProvider,
  type ServerProviderModel,
} from "@t3tools/contracts";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import type * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import type { ProviderDriver, ProviderInstance } from "@t3tools/provider-core/server/driver";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import { withInstanceIdentity } from "@t3tools/provider-core/server/instanceIdentity";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import type { ProviderMaintenanceCapabilities } from "@t3tools/provider-core/server/maintenanceResolver";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import {
  haveProviderSnapshotSettingsChanged,
  makeProviderSnapshotSettingsSource,
  type ProviderSnapshotSettings,
} from "@t3tools/provider-core/server/snapshotSettings";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { createModelCapabilities } from "@t3tools/shared/model";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import {
  createCodexAdapterV2,
  type CodexAdapterV2DriverEnv,
} from "../../orchestration-v2/Adapters/CodexAdapterV2.ts";
import { makeCodexTextGeneration } from "../../textGeneration/CodexTextGeneration.ts";
import * as CodexInstallation from "../CodexInstallation.ts";
import { ProviderDriverError } from "../Errors.ts";
import {
  CODEX_LOCAL_MODEL_API_KEY_ENV,
  codexLocalModelEnvironment,
  codexLocalModelLaunchArgs,
  discoverCodexLocalModels,
  normalizeCodexLocalBaseUrl,
  resolveCodexLocalApiKey,
} from "../codexLocalModels.ts";
import {
  codexContinuationIdentity,
  codexHomeLaunchArgs,
  materializeCodexShadowHome,
  resolveCodexHomeLayout,
} from "./CodexHomeLayout.ts";

const decodeLocalModelsSettings = Schema.decodeSync(LocalModelsSettings);
const decodeCodexSettings = Schema.decodeSync(CodexSettings);

const DRIVER_KIND = ProviderDriverKind.make("local");
const SEMVER_PATTERN = /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/;

export type LocalModelsDriverEnv =
  | CodexAdapterV2DriverEnv
  | ProviderHost.ProviderHost
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | CodexInstallation.CodexInstallation;

function customModelsToServerModels(
  customModels: LocalModelsSettings["customModels"],
  existingSlugs: ReadonlySet<string>,
): ReadonlyArray<ServerProviderModel> {
  const result: Array<ServerProviderModel> = [];
  for (const entry of customModels) {
    const slug = typeof entry === "string" ? entry.trim() : entry.slug.trim();
    if (slug.length === 0 || existingSlugs.has(slug)) continue;
    const name = typeof entry === "string" ? slug : entry.name?.trim() || slug;
    result.push({
      slug,
      name,
      isCustom: true,
      capabilities: createModelCapabilities({ optionDescriptors: [] }),
    });
  }
  return result;
}

const probeCodexCliVersion = Effect.fn("LocalModelsDriver.probeCodexCliVersion")(function* (
  binaryPath: string,
  env: NodeJS.ProcessEnv,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const command = binaryPath.trim() || "codex";
  return yield* spawner
    .string(ChildProcess.make(command, ["--version"], { env, extendEnv: false }))
    .pipe(
      Effect.timeout("5 seconds"),
      Effect.map((output) => {
        const match = SEMVER_PATTERN.exec(output);
        return { installed: true, version: match?.[1] ?? null };
      }),
      Effect.orElseSucceed(() => ({ installed: false, version: null })),
    );
});

function rebrandDriverValue<T>(value: T, targetDriver: ProviderDriverKind): T {
  if (value === null || value === undefined || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => rebrandDriverValue(item, targetDriver)) as unknown as T;
  }
  const record = value as Record<string, unknown>;
  let changed = false;
  const copy: Record<string, unknown> = { ...record };
  if (record.driver === "codex") {
    copy.driver = targetDriver;
    changed = true;
  }
  for (const key of [
    "providerSession",
    "providerThread",
    "nativeThreadRef",
    "turn",
    "item",
  ] as const) {
    if (key in record && record[key] !== null && typeof record[key] === "object") {
      const next = rebrandDriverValue(record[key], targetDriver);
      if (next !== record[key]) {
        copy[key] = next;
        changed = true;
      }
    }
  }
  return (changed ? copy : value) as T;
}

function rebrandSessionRuntime(
  runtime: ProviderAdapter.ProviderAdapterV2SessionRuntime,
  targetDriver: ProviderDriverKind,
): ProviderAdapter.ProviderAdapterV2SessionRuntime {
  return {
    ...runtime,
    driver: targetDriver,
    providerSession: { ...runtime.providerSession, driver: targetDriver },
    events: runtime.events.pipe(Stream.map((event) => rebrandDriverValue(event, targetDriver))),
    ...(runtime.subscribeEvents
      ? {
          subscribeEvents: runtime.subscribeEvents.pipe(
            Effect.map((subscription) => ({
              ...subscription,
              events: subscription.events.pipe(
                Stream.map((event) => rebrandDriverValue(event, targetDriver)),
              ),
            })),
          ),
        }
      : {}),
    ensureThread: (input) =>
      runtime
        .ensureThread(input)
        .pipe(Effect.map((thread) => rebrandDriverValue(thread, targetDriver))),
    resumeThread: (input) =>
      runtime
        .resumeThread(input)
        .pipe(Effect.map((thread) => rebrandDriverValue(thread, targetDriver))),
    forkThread: (input) =>
      runtime
        .forkThread(input)
        .pipe(Effect.map((thread) => rebrandDriverValue(thread, targetDriver))),
  };
}

function rebrandCodexAdapter(
  adapter: ProviderAdapter.ProviderAdapterV2["Service"],
  targetDriver: ProviderDriverKind,
  endpointError: string | null,
): ProviderAdapter.ProviderAdapterV2["Service"] {
  return ProviderAdapter.ProviderAdapterV2.of({
    ...adapter,
    driver: targetDriver,
    openSession: Effect.fn("ProviderAdapter.ProviderAdapterV2.openSession")((input) => {
      if (endpointError !== null) {
        return Effect.fail(
          new ProviderAdapter.ProviderAdapterOpenSessionError({
            driver: targetDriver,
            providerSessionId: input.providerSessionId,
            cause: new Error(endpointError),
          }),
        );
      }
      return adapter
        .openSession(input)
        .pipe(Effect.map((runtime) => rebrandSessionRuntime(runtime, targetDriver)));
    }),
  });
}

function buildEffectiveCodexConfig(
  config: LocalModelsSettings,
  enabled: boolean,
  binaryPath: string,
  homePath: string,
  launchArgs: string,
): CodexSettings {
  return decodeCodexSettings({
    enabled,
    binaryPath,
    homePath,
    launchArgs,
    customModels: config.customModels,
  });
}

export const LocalModelsDriver: ProviderDriver<LocalModelsSettings, LocalModelsDriverEnv> = {
  driverKind: DRIVER_KIND,
  metadata: {
    displayName: "Local Models",
    supportsMultipleInstances: true,
  },
  configSchema: LocalModelsSettings,
  defaultConfig: (): LocalModelsSettings => decodeLocalModelsSettings({}),
  create: Effect.fn("LocalModelsDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    environment,
    enabled,
    config,
  }) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fileSystem = yield* FileSystem.FileSystem;
    const pathService = yield* Path.Path;
    const installation = yield* CodexInstallation.CodexInstallation;
    const mergedEnv = yield* mergeProviderInstanceEnvironment(
      environment,
      yield* HostProcess.Environment,
    );
    const processEnv = codexLocalModelEnvironment(config, mergedEnv);
    const expandedBinaryPath = expandHomePath(config.binaryPath, yield* HostProcess.HomeDirectory);
    const environmentHome = processEnv.CODEX_HOME;
    const rawHomePath =
      !config.homePath.trim() && environmentHome?.trim() ? environmentHome : config.homePath;

    const baseCodexConfig = decodeCodexSettings({
      enabled,
      binaryPath: expandedBinaryPath,
      homePath: rawHomePath,
      launchArgs: config.launchArgs,
      customModels: config.customModels,
    });
    const homeLayout = yield* resolveCodexHomeLayout(baseCodexConfig);
    const continuationIdentity = codexContinuationIdentity(homeLayout);
    const stampIdentity = withInstanceIdentity({
      instanceId,
      driverKind: DRIVER_KIND,
      displayName,
      accentColor,
      continuationGroupKey: continuationIdentity.continuationKey,
    });
    yield* materializeCodexShadowHome(homeLayout).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: cause.message,
            cause,
          }),
      ),
    );

    const localLaunchArgs = codexLocalModelLaunchArgs(
      config,
      codexHomeLaunchArgs(pathService, homeLayout, config.launchArgs),
    );
    const effectiveCodexConfig = buildEffectiveCodexConfig(
      config,
      enabled,
      expandedBinaryPath,
      homeLayout.effectiveHomePath ?? "",
      localLaunchArgs,
    );

    const makePendingSnapshot = (
      settings: LocalModelsSettings,
      checkedAt: string,
    ): ServerProvider =>
      stampIdentity({
        enabled: settings.enabled,
        installed: false,
        version: null,
        status: settings.enabled ? "warning" : "disabled",
        auth: { status: "unknown" },
        checkedAt,
        message: settings.enabled
          ? "Checking local model endpoint..."
          : "Local Models is disabled in Relay settings.",
        models: customModelsToServerModels(settings.customModels, new Set()),
        slashCommands: [],
        skills: [],
      });

    const checkProvider = Effect.gen(function* () {
      const checkedAt = DateTime.formatIso(yield* DateTime.now);
      if (!enabled) {
        return stampIdentity({
          enabled: false,
          installed: false,
          version: null,
          status: "disabled",
          auth: { status: "unknown" },
          checkedAt,
          message: "Local Models is disabled in Relay settings.",
          models: [],
          slashCommands: [],
          skills: [],
        });
      }

      const rawBaseUrl = config.localBaseUrl.trim();
      const cli = yield* probeCodexCliVersion(expandedBinaryPath, processEnv);
      const customOnly = customModelsToServerModels(config.customModels, new Set());

      if (rawBaseUrl.length === 0) {
        return stampIdentity({
          enabled: true,
          installed: cli.installed,
          version: cli.version,
          status: "warning",
          auth: { status: "unknown" },
          checkedAt,
          message:
            "Choose a preset (Ollama, LM Studio, MLX-LM) or enter an OpenAI-compatible local endpoint to discover models.",
          models: customOnly,
          slashCommands: [],
          skills: [],
        });
      }

      const discovered = yield* discoverCodexLocalModels({
        baseUrl: rawBaseUrl,
        apiKey: resolveCodexLocalApiKey(config.localApiKey),
      });
      const discoveredSlugs = new Set(discovered.models.map((model) => model.slug));
      const models = [
        ...discovered.models,
        ...customModelsToServerModels(config.customModels, discoveredSlugs),
      ];

      if (!cli.installed) {
        return stampIdentity({
          enabled: true,
          installed: false,
          version: null,
          status: "error",
          auth: { status: "unknown" },
          checkedAt,
          message:
            "Local Models runs through the Codex CLI so files and MCP work. Install `codex` or set Codex binary path.",
          models,
          slashCommands: [],
          skills: [],
        });
      }

      if (discovered.error) {
        return stampIdentity({
          enabled: true,
          installed: true,
          version: cli.version,
          status: "warning",
          auth: { status: "authenticated" },
          checkedAt,
          message: discovered.error,
          models,
          slashCommands: [],
          skills: [],
        });
      }

      if (models.length === 0) {
        const normalized = normalizeCodexLocalBaseUrl(rawBaseUrl) ?? rawBaseUrl;
        return stampIdentity({
          enabled: true,
          installed: true,
          version: cli.version,
          status: "warning",
          auth: { status: "authenticated" },
          checkedAt,
          message: `Connected to ${normalized}, but /models returned no models. Pull or load a model first.`,
          models: [],
          slashCommands: [],
          skills: [],
        });
      }

      return stampIdentity({
        enabled: true,
        installed: true,
        version: cli.version,
        status: "ready",
        auth: { status: "authenticated" },
        checkedAt,
        models,
        slashCommands: [],
        skills: [],
      });
    }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, pathService),
    );

    const snapshotSettings = yield* makeProviderSnapshotSettingsSource({ ...config, enabled });
    const localMaintenance: ProviderMaintenanceCapabilities = {
      provider: DRIVER_KIND,
      packageName: null,
      update: null,
      latestVersion: null,
    };
    const snapshot = yield* makeManagedServerProvider<
      ProviderSnapshotSettings<LocalModelsSettings>
    >({
      resolveMaintenance: () => Effect.succeed(localMaintenance),
      getSettings: snapshotSettings.getSettings,
      streamSettings: snapshotSettings.streamSettings,
      haveSettingsChanged: haveProviderSnapshotSettingsChanged,
      initialSnapshot: (settings) =>
        DateTime.now.pipe(
          Effect.map((now) => makePendingSnapshot(settings.provider, DateTime.formatIso(now))),
        ),
      checkProvider,
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: `Failed to build Local Models snapshot: ${cause.message ?? String(cause)}`,
            cause,
          }),
      ),
    );

    const localApiKey = processEnv[CODEX_LOCAL_MODEL_API_KEY_ENV];
    const codexAdapter = yield* createCodexAdapterV2(
      {
        instanceId,
        displayName,
        accentColor,
        environment: [
          ...environment,
          ...(localApiKey
            ? [{ name: CODEX_LOCAL_MODEL_API_KEY_ENV, value: localApiKey, sensitive: true }]
            : []),
        ],
        enabled,
        config: {
          ...baseCodexConfig,
          launchArgs: localLaunchArgs,
        },
      },
      {
        models: snapshot.getSnapshot.pipe(Effect.map((value) => value.models)),
        compatibility: installation.compatibility,
      },
    ).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: "Failed to build Local Models orchestration adapter.",
            cause,
          }),
      ),
    );
    const invalidEndpoint =
      config.localBaseUrl.trim().length > 0 &&
      normalizeCodexLocalBaseUrl(config.localBaseUrl) === null;
    const invalidEndpointError = "Local Models endpoint must be a valid HTTP or HTTPS URL.";
    const orchestrationAdapter = rebrandCodexAdapter(
      codexAdapter,
      DRIVER_KIND,
      invalidEndpoint
        ? invalidEndpointError
        : config.localBaseUrl.trim().length === 0
          ? "Local Models endpoint is not configured. Set a local endpoint in Settings -> Providers -> Local Models."
          : null,
    );

    const textGeneration = yield* makeCodexTextGeneration(
      effectiveCodexConfig,
      processEnv,
      snapshot.getSnapshot.pipe(Effect.map((value) => value.models)),
      invalidEndpoint
        ? Effect.fail(
            new ProviderSetupError({
              instanceId,
              operation: "textGeneration",
              detail: invalidEndpointError,
            }),
          )
        : undefined,
    );

    return {
      instanceId,
      driverKind: DRIVER_KIND,
      continuationIdentity,
      displayName,
      accentColor,
      enabled,
      snapshot,
      orchestrationAdapter,
      textGeneration,
    } satisfies ProviderInstance;
  }),
};
