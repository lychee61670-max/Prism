import { describe, expect, it } from "vite-plus/test";
import {
  NodeId,
  RunId,
  type OrchestrationV2ProviderTurn,
  type TurnTokenUsage,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { summarizeConversationUsage } from "./ConversationUsage.logic";

const startedAt = DateTime.makeUnsafe(0);
const run = (id: string, status = "completed" as const) => ({
  id: RunId.make(id),
  status,
  startedAt,
});
const node = (id: string, runId: string) => ({
  id: NodeId.make(id),
  runId: RunId.make(runId),
  kind: "root_turn" as const,
});
const turn = (
  nodeId: string,
  usage?: TurnTokenUsage,
): Pick<OrchestrationV2ProviderTurn, "nodeId" | "startedAt" | "turnTokenUsage"> => ({
  nodeId: NodeId.make(nodeId),
  startedAt,
  ...(usage ? { turnTokenUsage: usage } : {}),
});
const complete = (inputTokens: number, outputTokens: number): TurnTokenUsage => ({
  usageScope: "main_agent",
  usageStatus: "complete",
  inputTokens,
  outputTokens,
  hasSubagents: false,
});

describe("conversation usage", () => {
  it("adds distinct provider attempts across models without double-counting cache or reasoning", () => {
    expect(
      summarizeConversationUsage({
        runs: [run("one"), run("two")],
        nodes: [node("a", "one"), node("b", "two")],
        providerTurns: [
          turn("a", { ...complete(100, 20), cachedInputTokens: 80, reasoningTokens: 10 }),
          turn("a", complete(40, 10)),
          turn("b", { ...complete(200, 30), otherUsage: { inputTokens: 50, outputTokens: 5 } }),
        ],
      }),
    ).toEqual({
      turns: 2,
      totalTokens: 455,
      inputTokens: 340,
      outputTokens: 60,
      cachedInputTokens: 80,
      otherTokens: 55,
      partial: false,
    });
  });
  it("counts interrupted work but excludes queued, rewound and child work already in other usage", () => {
    const result = summarizeConversationUsage({
      runs: [
        run("one"),
        { ...run("two"), status: "interrupted" },
        { ...run("queued"), startedAt: null },
        { ...run("old"), status: "rolled_back" },
      ],
      nodes: [
        node("a", "one"),
        node("b", "two"),
        node("q", "queued"),
        node("o", "old"),
        { ...node("child", "one"), kind: "subagent" },
      ],
      providerTurns: [
        turn("a", complete(100, 20)),
        turn("b", complete(40, 10)),
        turn("q", complete(500, 500)),
        turn("o", complete(500, 500)),
        turn("child", complete(500, 500)),
      ],
    });
    expect(result.turns).toBe(2);
    expect(result.totalTokens).toBe(170);
    expect(result.partial).toBe(false);
  });
  it("keeps unknown usage unavailable and marks incomplete totals as lower bounds", () => {
    expect(
      summarizeConversationUsage({
        runs: [run("one")],
        nodes: [node("a", "one")],
        providerTurns: [turn("a")],
      }),
    ).toMatchObject({ totalTokens: null, partial: true });
    expect(
      summarizeConversationUsage({
        runs: [run("one"), run("two")],
        nodes: [node("a", "one")],
        providerTurns: [turn("a", complete(100, 20))],
      }),
    ).toMatchObject({ turns: 2, totalTokens: 120, partial: true });
    expect(
      summarizeConversationUsage({
        runs: [run("one")],
        nodes: [node("a", "one")],
        providerTurns: [
          turn("a", {
            usageScope: "main_agent",
            usageStatus: "partial",
            hasSubagents: false,
            inputTokens: 40,
          }),
        ],
      }),
    ).toMatchObject({ totalTokens: 40, partial: true });
  });
  it("keeps missing main-agent counters unknown while retaining reported other work", () => {
    expect(
      summarizeConversationUsage({
        runs: [run("one")],
        nodes: [node("a", "one")],
        providerTurns: [
          turn("a", {
            usageScope: "main_agent",
            usageStatus: "unavailable",
            hasSubagents: true,
            otherUsage: { inputTokens: 40, outputTokens: 10 },
          }),
        ],
      }),
    ).toMatchObject({ totalTokens: 50, inputTokens: null, outputTokens: null, partial: true });
  });
  it("does not treat a local command's counters as model usage", () => {
    expect(
      summarizeConversationUsage({
        runs: [run("one")],
        nodes: [node("a", "one")],
        providerTurns: [turn("a", { ...complete(40, 0), localCommand: true })],
      }),
    ).toMatchObject({ totalTokens: null, partial: false });
  });
});
