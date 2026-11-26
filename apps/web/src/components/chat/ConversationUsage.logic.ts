import type {
  OrchestrationV2ExecutionNode,
  OrchestrationV2ProviderTurn,
  OrchestrationV2Run,
} from "@t3tools/contracts";

export function summarizeConversationUsage(input: {
  readonly runs: ReadonlyArray<Pick<OrchestrationV2Run, "id" | "status" | "startedAt">>;
  readonly nodes: ReadonlyArray<Pick<OrchestrationV2ExecutionNode, "id" | "runId" | "kind">>;
  readonly providerTurns: ReadonlyArray<
    Pick<OrchestrationV2ProviderTurn, "nodeId" | "startedAt" | "turnTokenUsage">
  >;
}) {
  const runs = new Set(
    input.runs
      .filter((run) => run.startedAt !== null && run.status !== "rolled_back")
      .map((run) => run.id),
  );
  const rootRuns = new Map(
    input.nodes
      .filter((node) => node.kind === "root_turn" && node.runId !== null && runs.has(node.runId))
      .map((node) => [node.id, node.runId]),
  );
  const reportedRuns = new Set<string>();
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cachedInputTokens: number | null = null;
  let otherTokens = 0;
  let reportedTurns = 0;
  let partial = false;
  for (const turn of input.providerTurns) {
    const runId = rootRuns.get(turn.nodeId);
    if (runId == null || turn.startedAt === null) continue;
    reportedRuns.add(runId);
    const usage = turn.turnTokenUsage;
    if (usage?.localCommand) continue;
    if (
      usage === undefined ||
      usage.usageStatus !== "complete" ||
      (usage.hasSubagents && usage.otherUsage === undefined)
    )
      partial = true;
    if (
      usage?.inputTokens !== undefined ||
      usage?.outputTokens !== undefined ||
      usage?.otherUsage !== undefined
    ) {
      reportedTurns++;
      if (usage.inputTokens !== undefined) inputTokens = (inputTokens ?? 0) + usage.inputTokens;
      if (usage.outputTokens !== undefined) outputTokens = (outputTokens ?? 0) + usage.outputTokens;
      if (usage.cachedInputTokens !== undefined)
        cachedInputTokens = (cachedInputTokens ?? 0) + usage.cachedInputTokens;
      otherTokens += (usage.otherUsage?.inputTokens ?? 0) + (usage.otherUsage?.outputTokens ?? 0);
    }
  }
  return {
    turns: runs.size,
    totalTokens: reportedTurns > 0 ? (inputTokens ?? 0) + (outputTokens ?? 0) + otherTokens : null,
    inputTokens,
    outputTokens,
    cachedInputTokens,
    otherTokens,
    partial: partial || reportedRuns.size < runs.size,
  };
}
