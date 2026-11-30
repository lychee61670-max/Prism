import type { CustomModelSetting, ServerProviderModel } from "@t3tools/contracts";
import { providerModelsFromSettings } from "@t3tools/provider-core/server/snapshotProbe";

export const DEFAULT_DEEPSEEK_MODEL = "deepseek-chat";
export const DEEPSEEK_DEFAULT_CONTEXT_WINDOW = 128_000;

export const BUILT_IN_DEEPSEEK_MODELS: ReadonlyArray<ServerProviderModel> = [
  {
    slug: "deepseek-chat",
    name: "DeepSeek Chat",
    shortName: "DeepSeek Chat",
    isCustom: false,
    capabilities: null,
  },
  {
    slug: "deepseek-reasoner",
    name: "DeepSeek Reasoner",
    shortName: "DeepSeek Reasoner",
    isCustom: false,
    capabilities: null,
  },
];

const MODEL_CONTEXT_WINDOWS: Readonly<Record<string, number>> = {
  "deepseek-chat": 128_000,
  "deepseek-reasoner": 128_000,
  "deepseek-coder": 128_000,
};

function formatDiscoveredDeepSeekModelName(slug: string): string {
  return slug
    .split(/[-_/]+/)
    .filter((part) => part.length > 0)
    .map((part) =>
      part.toLowerCase() === "deepseek" ? "DeepSeek" : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ");
}

export function buildDeepSeekModels(
  discoveredSlugs: ReadonlyArray<string>,
  customModels: ReadonlyArray<CustomModelSetting>,
): ReadonlyArray<ServerProviderModel> {
  const seen = new Set(BUILT_IN_DEEPSEEK_MODELS.map((model) => model.slug));
  const merged: ServerProviderModel[] = [...BUILT_IN_DEEPSEEK_MODELS];

  for (const rawSlug of discoveredSlugs) {
    const slug = rawSlug.trim();
    if (!slug || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    const name = formatDiscoveredDeepSeekModelName(slug);
    merged.push({
      slug,
      name,
      shortName: name,
      isCustom: false,
      capabilities: null,
    });
  }

  return providerModelsFromSettings(merged, customModels, null);
}

export function getDeepSeekModelContextWindow(modelSlug: string): number {
  return MODEL_CONTEXT_WINDOWS[modelSlug] ?? DEEPSEEK_DEFAULT_CONTEXT_WINDOW;
}
