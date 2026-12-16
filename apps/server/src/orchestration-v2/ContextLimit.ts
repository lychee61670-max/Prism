import type { OrchestrationV2ProviderTurnTokenUsage } from "@t3tools/contracts";
import {
  DEFAULT_CONTEXT_LIMIT_HANDOFF_PERCENT,
  type ServerSettings,
} from "@t3tools/contracts/settings";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

export const defaultContextLimitThreshold = Config.Int("T3CODE_CONTEXT_LIMIT_HANDOFF_PERCENT").pipe(
  Config.withDefault(DEFAULT_CONTEXT_LIMIT_HANDOFF_PERCENT),
  Effect.orElseSucceed(() => DEFAULT_CONTEXT_LIMIT_HANDOFF_PERCENT),
);

export const readContextLimitThreshold = <E>(
  settings: Effect.Effect<Pick<ServerSettings, "contextLimitHandoffPercent">, E>,
  fallback: number,
) =>
  settings.pipe(
    Effect.map((value) => value.contextLimitHandoffPercent ?? fallback),
    Effect.orElseSucceed(() => fallback),
  );

export function isContextLimitReached(
  usage: Pick<OrchestrationV2ProviderTurnTokenUsage, "usedTokens" | "maxTokens"> | undefined,
  threshold: number,
): boolean {
  return (
    threshold > 0 &&
    threshold < 100 &&
    usage?.maxTokens != null &&
    usage.maxTokens > 0 &&
    usage.usedTokens * 100 >= usage.maxTokens * threshold
  );
}
