import type { ThreadTokenUsageSnapshot } from "@t3tools/contracts";

export function isContextLimitReached(
  usage: Pick<ThreadTokenUsageSnapshot, "usedTokens" | "maxTokens"> | null | undefined,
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
