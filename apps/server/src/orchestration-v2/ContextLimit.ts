import type { OrchestrationV2ProviderTurnTokenUsage } from "@t3tools/contracts";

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
