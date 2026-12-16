import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it } from "vite-plus/test";

import { providerInstanceEntriesFor } from "../../providerInstances";
import { resolveDefaultModelSettingsPresentation } from "./ProjectDefaultsSettings.logic";

const codexId = ProviderInstanceId.make("codex");
const high = [{ id: "reasoningEffort", value: "high" }];
const savedCodex = createModelSelection(codexId, "gpt-5.6", high);
function provider(input: {
  instanceId: string;
  driver: string;
  enabled?: boolean;
  availability?: ServerProvider["availability"];
  models: ReadonlyArray<string>;
}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(input.instanceId),
    driver: ProviderDriverKind.make(input.driver),
    enabled: input.enabled ?? true,
    installed: true,
    version: null,
    status: "ready",
    ...(input.availability ? { availability: input.availability } : {}),
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: input.models.map((slug, index) => ({
      slug,
      name: slug,
      isCustom: false,
      ...(index === 0 ? { isDefault: true } : {}),
      capabilities: {},
    })),
    slashCommands: [],
    skills: [],
  };
}

const codexAndDeepSeek = [
  provider({ instanceId: "codex", driver: "codex", models: ["gpt-5.6"] }),
  provider({ instanceId: "deepseek", driver: "deepseek", models: ["deepseek-chat"] }),
];

function present(
  providers: ReadonlyArray<ServerProvider>,
  overrides: Partial<UnifiedSettings> = {},
) {
  const settings = {
    ...DEFAULT_UNIFIED_SETTINGS,
    defaultModelSelection: savedCodex,
    ...overrides,
  };
  return resolveDefaultModelSettingsPresentation({
    entries: providerInstanceEntriesFor(providers, settings, null),
    providers,
    settings,
    projectId: null,
  });
}

const codexOff: Partial<UnifiedSettings> = {
  providerInstances: {
    [codexId]: { driver: ProviderDriverKind.make("codex"), enabled: false },
  },
};

describe("resolveDefaultModelSettingsPresentation", () => {
  it("keeps the saved model and explains why when its provider cannot run", () => {
    const withoutCodex = codexAndDeepSeek.filter((entry) => entry.instanceId !== codexId);
    const codexUnavailable = codexAndDeepSeek.map((entry) =>
      entry.instanceId === codexId ? { ...entry, availability: "unavailable" as const } : entry,
    );
    // Settings turn Codex off before the server snapshot reflects it.
    expect(present(codexAndDeepSeek, codexOff)).toEqual({
      selection: savedCodex,
      providerNote: "Codex is turned off.",
    });
    expect(present(codexUnavailable)).toEqual({
      selection: savedCodex,
      providerNote: "Codex is unavailable.",
    });
    expect(present(withoutCodex)).toEqual({
      selection: savedCodex,
      providerNote: "This provider is not available on this environment.",
    });
  });

  it("leaves effort editable when the saved provider can run", () => {
    expect(present(codexAndDeepSeek)).toEqual({ selection: savedCodex, providerNote: null });
  });

  it("still follows a hidden model on the same provider", () => {
    const row = present(
      [
        provider({
          instanceId: "codex",
          driver: "codex",
          models: ["gpt-5.5", "gpt-5.6"],
        }),
      ],
      {
        providerModelPreferences: {
          [codexId]: { hiddenModels: ["gpt-5.6"], modelOrder: [] },
        },
      },
    );
    expect(row.providerNote).toBeNull();
    expect(row.selection).toMatchObject({ instanceId: codexId, model: "gpt-5.5" });
  });
});
