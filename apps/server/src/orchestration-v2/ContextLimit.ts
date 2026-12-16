import type { OrchestrationV2ProviderTurnTokenUsage } from "@t3tools/contracts";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

export const contextLimitThreshold = Config.Int("T3CODE_CONTEXT_LIMIT_HANDOFF_PERCENT").pipe(
  Config.withDefault(85),
  Effect.orElseSucceed(() => 85),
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
