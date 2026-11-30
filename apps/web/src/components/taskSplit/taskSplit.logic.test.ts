import {
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  ThreadId,
  TurnItemId,
  type ModelSelection,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { ProviderInstanceEntry } from "../../providerInstances";
import type { ModelEsque } from "../chat/providerIconUtils";
import {
  buildAiMergePrompt,
  buildCombinedAssignmentContext,
  buildStructuredMergedAnswer,
  extractSectionsFromText,
  extractThreadProgress,
  inferSectionRole,
  mergeAdjacentSections,
  parseSplitResponse,
  suggestModelForSection,
  type TaskSplitSection,
} from "./taskSplit.logic";

function makeInstanceEntry(input: {
  id: string;
  driverKind: ProviderInstanceEntry["driverKind"];
  displayName: string;
  models: ReadonlyArray<{ slug: string; name: string }>;
  ready?: boolean;
}): ProviderInstanceEntry {
  const ready = input.ready ?? true;
  const models = input.models.map((model) => ({
    slug: model.slug,
    name: model.name,
    isCustom: false,
    capabilities: null,
  }));
  return {
    instanceId: ProviderInstanceId.make(input.id),
    driverKind: input.driverKind,
    displayName: input.displayName,
    enabled: ready,
    installed: ready,
    status: ready ? "ready" : "disabled",
    availability: ready ? "ready" : "unavailable",
    models,
    snapshot: {
      provider: input.driverKind,
      status: ready ? "ready" : "disabled",
      available: ready,
      auth: { status: ready ? "authenticated" : "unauthenticated" },
      checkedAt: "2026-11-30T00:00:00.000Z",
      models,
      slashCommands: [],
      skills: [],
    },
  } as unknown as ProviderInstanceEntry;
}

describe("taskSplit.logic", () => {
  it("parses valid JSON split responses wrapped in markdown fences", () => {
    const raw = [
      "```json",
      JSON.stringify({
        assignmentTitle: "Algorithms Homework 4",
        sections: [
          {
            title: "Part 1: Proof of Correctness",
            description: "Prove the greedy choice property.",
            prompt: "Prove by induction that the greedy interval scheduling algorithm is optimal.",
            recommendedRole: "reasoning",
          },
          {
            title: "Part 2: Python Implementation",
            description: "Implement and benchmark the algorithm.",
            prompt: "Write a clean Python implementation with O(n log n) runtime and unit tests.",
            recommendedRole: "coding",
          },
        ],
      }),
      "```",
    ].join("\n");

    const parsed = parseSplitResponse(raw, "fallback text");
    expect(parsed.usedFallback).toBe(false);
    expect(parsed.assignmentTitle).toBe("Algorithms Homework 4");
    expect(parsed.sections).toHaveLength(2);
    expect(parsed.sections[0]?.recommendedRole).toBe("reasoning");
    expect(parsed.sections[1]?.recommendedRole).toBe("coding");
  });

  it("parses an unfenced top-level JSON array without falling back", () => {
    const raw = `Here are the sections:\n[{"title": "Part A", "prompt": "Solve part A", "recommendedRole": "reasoning"}, {"title": "Part B", "prompt": "Implement part B in Python", "recommendedRole": "coding"}]`;
    const parsed = parseSplitResponse(raw, "fallback text");
    expect(parsed.usedFallback).toBe(false);
    expect(parsed.sections).toHaveLength(2);
    expect(parsed.sections[0]?.title).toBe("Part A");
    expect(parsed.sections[1]?.recommendedRole).toBe("coding");
  });

  it("falls back to heading extraction for Chinese and numbered assignment prompts", () => {
    const assignment = [
      "一、文献综述与背景分析",
      "整理近三年关于分布式共识算法的核心论文并总结优缺点。",
      "",
      "二、数学推导与复杂度证明",
      "证明 Raft 选举安全性定理并给出时间复杂度推导。",
      "",
      "三、代码实现与实验",
      "使用 Python 实现简化版状态机并运行对比测试。",
    ].join("\n");

    const sections = extractSectionsFromText(assignment);
    expect(sections).toHaveLength(3);
    expect(sections[0]?.title).toContain("文献综述");
    expect(sections[1]?.recommendedRole).toBe("reasoning");
    expect(sections[2]?.recommendedRole).toBe("coding");

    const parsed = parseSplitResponse("not json at all", assignment);
    expect(parsed.usedFallback).toBe(true);
    expect(parsed.sections).toHaveLength(3);
  });

  it("suggests Codex for coding, DeepSeek reasoner for math/reasoning, and Antigravity for writing", () => {
    const codex = makeInstanceEntry({
      id: "codex-default",
      driverKind: ProviderDriverKind.make("codex"),
      displayName: "Codex",
      models: [{ slug: "gpt-5.3-codex", name: "GPT-5.3 Codex" }],
    });
    const antigravity = makeInstanceEntry({
      id: "antigravity-default",
      driverKind: ProviderDriverKind.make("antigravity"),
      displayName: "Antigravity",
      models: [{ slug: "gemini-2.5-pro", name: "Gemini 2.5 Pro" }],
    });
    const deepseek = makeInstanceEntry({
      id: "deepseek-default",
      driverKind: ProviderDriverKind.make("deepseek"),
      displayName: "DeepSeek",
      models: [
        { slug: "deepseek-chat", name: "DeepSeek Chat" },
        { slug: "deepseek-reasoner", name: "DeepSeek Reasoner (R1)" },
      ],
    });
    const entries = [codex, antigravity, deepseek];
    const modelMap = new Map<ProviderInstanceId, ReadonlyArray<ModelEsque>>(
      entries.map((entry) => [entry.instanceId, entry.models]),
    );

    const codingPick = suggestModelForSection("coding", entries, modelMap, null);
    expect(codingPick).toEqual({
      instanceId: codex.instanceId,
      model: "gpt-5.3-codex",
    });

    const reasoningPick = suggestModelForSection("reasoning", entries, modelMap, null);
    expect(reasoningPick).toEqual({
      instanceId: deepseek.instanceId,
      model: "deepseek-reasoner",
    });

    const writingPick = suggestModelForSection("writing", entries, modelMap, null);
    expect(writingPick).toEqual({
      instanceId: antigravity.instanceId,
      model: "gemini-2.5-pro",
    });
  });

  it("merges adjacent sections cleanly and resets stale thread links", () => {
    const selection: ModelSelection = {
      instanceId: ProviderInstanceId.make("codex-default"),
      model: "gpt-5.3-codex",
    };
    const sections: ReadonlyArray<TaskSplitSection> = [
      {
        id: "s1",
        title: "Part 1",
        description: "First part",
        prompt: "Solve question 1.",
        recommendedRole: "reasoning",
        suggestedSelection: selection,
        modelSelection: selection,
        threadId: ThreadId.make("t1"),
        cachedOutput: "Answer 1",
        lastRunAt: "2026-11-30T00:00:00.000Z",
      },
      {
        id: "s2",
        title: "Part 2",
        description: "Second part",
        prompt: "Solve question 2.",
        recommendedRole: "writing",
        suggestedSelection: selection,
        modelSelection: selection,
        threadId: ThreadId.make("t2"),
        cachedOutput: "Answer 2",
        lastRunAt: "2026-11-30T00:00:00.000Z",
      },
    ];

    const merged = mergeAdjacentSections(sections, 0, 1);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.title).toBe("Part 1 & Part 2");
    expect(merged[0]?.prompt).toContain("Solve question 1.");
    expect(merged[0]?.prompt).toContain("Solve question 2.");
    expect(merged[0]?.threadId).toBeNull();
    expect(merged[0]?.cachedOutput).toBe("");
  });

  it("extracts live progress and error messages from thread projections", () => {
    const runId = RunId.make("run-1");
    const baseProjection = {
      runs: [{ id: runId, status: "running" }],
      messages: [],
      turnItems: [
        {
          id: TurnItemId.make("ti-1"),
          runId,
          type: "assistant_message",
          text: "Working on proof...",
          streaming: true,
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;

    expect(extractThreadProgress(baseProjection)).toEqual({
      status: "running",
      outputText: "Working on proof...",
      errorMessage: null,
      isStreaming: true,
    });

    const failedProjection = {
      runs: [{ id: runId, status: "failed" }],
      messages: [],
      turnItems: [
        {
          id: TurnItemId.make("ti-2"),
          runId,
          type: "error",
          failure: { message: "Rate limit exceeded" },
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;

    expect(extractThreadProgress(failedProjection)).toEqual({
      status: "failed",
      outputText: "",
      errorMessage: "Rate limit exceeded",
      isStreaming: false,
    });
  });

  it("builds structured merged markdown and AI merge prompts", () => {
    const merged = buildStructuredMergedAnswer({
      assignmentTitle: "Operating Systems Lab 2",
      sections: [
        {
          title: "Scheduler Analysis",
          modelLabel: "DeepSeek · deepseek-reasoner",
          outputText: "CFS maintains a red-black tree ordered by vruntime.",
        },
        {
          title: "Code Patch",
          modelLabel: "Codex · gpt-5.3-codex",
          outputText: "```c\nvoid schedule(void) {}\n```",
        },
      ],
    });

    expect(merged).toContain("# Operating Systems Lab 2");
    expect(merged).toContain("## 1. Scheduler Analysis");
    expect(merged).toContain("## 2. Code Patch");
    expect(merged).toContain("DeepSeek · deepseek-reasoner");

    const aiPrompt = buildAiMergePrompt({
      assignmentTitle: "Operating Systems Lab 2",
      assignmentContext: "Analyze CFS and write a patch.",
      sections: [
        { title: "Scheduler Analysis", outputText: "CFS details" },
        { title: "Code Patch", outputText: "Patch details" },
      ],
    });
    expect(aiPrompt).toContain("Operating Systems Lab 2");
    expect(aiPrompt).toContain("Section 1: Scheduler Analysis");
    expect(aiPrompt).toContain("Section 2: Code Patch");
  });

  it("combines pasted assignment text with extracted PDF/text attachments and infers roles", () => {
    const combined = buildCombinedAssignmentContext("Main prompt", [
      {
        id: "a1",
        name: "rubric.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        kind: "pdf",
        extractedText: "Rubric section 1",
      },
      {
        id: "a2",
        name: "diagram.png",
        mimeType: "image/png",
        sizeBytes: 2048,
        kind: "image",
      },
    ]);

    expect(combined).toContain("Main prompt");
    expect(combined).toContain("--- File: rubric.pdf ---");
    expect(combined).toContain("Rubric section 1");
    expect(combined).toContain("[Attached image: diagram.png");
    expect(inferSectionRole("Implement Python script and unit tests")).toBe("coding");
    expect(inferSectionRole("Write a 1500-word essay summary")).toBe("writing");
  });
});
