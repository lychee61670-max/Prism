import type {
  ChatAttachment,
  ModelSelection,
  OrchestrationV2ThreadProjection,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { msg } from "gt-react";

import { m } from "../../i18n/messages";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";
import type { ModelEsque } from "../chat/providerIconUtils";

export function nowIsoTimestamp(): string {
  return new Date().toISOString();
}

export type TaskSplitRole = "coding" | "reasoning" | "writing" | "research" | "general";

export type TaskSplitSectionStatus = "idle" | "queued" | "running" | "completed" | "failed";

export interface TaskSplitAttachmentItem {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly kind: "text" | "pdf" | "image";
  /** Extracted text for text/markdown/PDF files so text-only models also see the content. */
  readonly extractedText?: string | undefined;
  /** Preview data URL for uploaded images (in-memory only, not persisted to localStorage). */
  readonly previewUrl?: string | undefined;
  /** Uploaded server attachment reference once uploaded. */
  readonly uploadedAttachment?: ChatAttachment | undefined;
}

export interface TaskSplitSection {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly prompt: string;
  readonly recommendedRole: TaskSplitRole;
  readonly suggestedSelection: ModelSelection | null;
  readonly modelSelection: ModelSelection | null;
  readonly threadId: ThreadId | null;
  readonly cachedOutput: string;
  readonly lastRunAt: string | null;
}

export interface ParsedSplitSection {
  readonly title: string;
  readonly description: string;
  readonly prompt: string;
  readonly recommendedRole: TaskSplitRole;
}

export interface ParsedSplitResult {
  readonly assignmentTitle: string | null;
  readonly sections: ReadonlyArray<ParsedSplitSection>;
  readonly usedFallback: boolean;
}

export interface DerivedThreadProgress {
  readonly status: TaskSplitSectionStatus;
  readonly outputText: string;
  readonly errorMessage: string | null;
  readonly isStreaming: boolean;
}

const VALID_ROLES = new Set<TaskSplitRole>([
  "coding",
  "reasoning",
  "writing",
  "research",
  "general",
]);

function normalizeRole(value: unknown): TaskSplitRole {
  if (typeof value !== "string") return "general";
  const lower = value.trim().toLowerCase();
  if (VALID_ROLES.has(lower as TaskSplitRole)) return lower as TaskSplitRole;
  if (/(code|program|implement|script|sql|debug|algorithm|编程|代码|实现)/.test(lower)) {
    return "coding";
  }
  if (/(math|proof|reason|logic|calcul|deriv|analy|数学|推导|证明|计算|推理)/.test(lower)) {
    return "reasoning";
  }
  if (/(write|essay|report|summar|draft|polish|写作|论文|报告|总结|润色)/.test(lower)) {
    return "writing";
  }
  if (/(research|literature|survey|background|review|调研|文献|资料|背景)/.test(lower)) {
    return "research";
  }
  return "general";
}

export function inferSectionRole(text: string): TaskSplitRole {
  const lower = text.toLowerCase();
  if (
    /(code|coding|program|python|java|typescript|c\+\+|sql|implement|function|debug|script|代码|编程|程序|实现|脚本|仿真)/.test(
      lower,
    )
  ) {
    return "coding";
  }
  if (
    /(prove|proof|theorem|equation|matrix|calculus|probability|statistics|derive|math|formula|证明|推导|计算|方程|微积分|概率|统计|数学|逻辑)/.test(
      lower,
    )
  ) {
    return "reasoning";
  }
  if (
    /(research|literature|survey|compare|case study|background|sources|reference|调研|文献|对比|案例|背景|资料|原理梳理)/.test(
      lower,
    )
  ) {
    return "research";
  }
  if (
    /(essay|write|writing|summary|conclusion|reflection|report|abstract|discussion|写作|论述|总结|报告|摘要|感想|润色)/.test(
      lower,
    )
  ) {
    return "writing";
  }
  return "general";
}

export function buildCombinedAssignmentContext(
  assignmentText: string,
  attachments: ReadonlyArray<TaskSplitAttachmentItem>,
): string {
  const parts: string[] = [];
  const trimmed = assignmentText.trim();
  if (trimmed.length > 0) {
    parts.push(trimmed);
  }
  for (const attachment of attachments) {
    if (attachment.extractedText && attachment.extractedText.trim().length > 0) {
      parts.push(`--- File: ${attachment.name} ---\n${attachment.extractedText.trim()}`);
    } else if (attachment.kind === "image") {
      parts.push(`[Attached image: ${attachment.name}]`);
    } else if (attachment.kind === "pdf") {
      parts.push(`[Attached PDF: ${attachment.name}]`);
    }
  }
  return parts.join("\n\n").trim();
}

export function buildSplitPrompt(input: {
  readonly assignmentTitle: string;
  readonly assignmentText: string;
  readonly attachments: ReadonlyArray<TaskSplitAttachmentItem>;
}): string {
  const combined = buildCombinedAssignmentContext(input.assignmentText, input.attachments);
  const titleLine = input.assignmentTitle.trim()
    ? `Assignment title: ${input.assignmentTitle.trim()}\n\n`
    : "";
  return [
    "You are a study & assignment planning assistant. Break the user's assignment into 2 to 6 clear, self-contained major sections that different AI models can work on in parallel.",
    "",
    "Respond ONLY with a single JSON code block matching this exact schema:",
    "```json",
    "{",
    '  "assignmentTitle": "Short title for the assignment",',
    '  "sections": [',
    "    {",
    '      "title": "Concise section title (same language as the assignment)",',
    '      "description": "One-sentence summary of what this section covers",',
    '      "prompt": "Detailed, self-contained instructions for the model assigned to this section",',
    '      "recommendedRole": "coding | reasoning | writing | research | general"',
    "    }",
    "  ]",
    "}",
    "```",
    "",
    "Guidelines:",
    "- Keep the language (Chinese, English, etc.) consistent with the user's assignment.",
    "- Preserve every requirement, question, constraint, and rubric item from the assignment.",
    "- Make each section independent enough to run in parallel, while stating any assumptions clearly.",
    "",
    `${titleLine}Assignment requirements:\n${combined || "(See attached files.)"}`,
  ].join("\n");
}

function tryParseJsonCandidate(candidate: string): unknown {
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function extractSectionsFromParsedJson(parsed: unknown): ParsedSplitResult | null {
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const rawSections = Array.isArray(parsed)
    ? parsed
    : Array.isArray(record.sections)
      ? record.sections
      : Array.isArray(record.tasks)
        ? record.tasks
        : null;
  if (!rawSections || rawSections.length === 0) return null;

  const sections: ParsedSplitSection[] = [];
  for (let i = 0; i < rawSections.length; i++) {
    const item = rawSections[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const title = typeof obj.title === "string" ? obj.title.trim() : "";
    const description =
      typeof obj.description === "string"
        ? obj.description.trim()
        : typeof obj.summary === "string"
          ? obj.summary.trim()
          : "";
    const prompt =
      typeof obj.prompt === "string"
        ? obj.prompt.trim()
        : typeof obj.instructions === "string"
          ? obj.instructions.trim()
          : description;
    if (!title && !prompt) continue;
    const finalTitle = title || `Section ${sections.length + 1}`;
    const finalPrompt = prompt || finalTitle;
    const role =
      obj.recommendedRole !== undefined
        ? normalizeRole(obj.recommendedRole)
        : inferSectionRole(`${finalTitle}\n${description}\n${finalPrompt}`);
    sections.push({
      title: finalTitle,
      description: description || finalPrompt.slice(0, 140),
      prompt: finalPrompt,
      recommendedRole: role,
    });
  }
  if (sections.length === 0) return null;

  const assignmentTitle =
    typeof record.assignmentTitle === "string" && record.assignmentTitle.trim().length > 0
      ? record.assignmentTitle.trim()
      : typeof record.title === "string" && record.title.trim().length > 0
        ? record.title.trim()
        : null;
  return {
    assignmentTitle,
    sections,
    usedFallback: false,
  };
}

/**
 * Heuristic splitter for plain-text / markdown assignments when the model returns
 * non-JSON output (e.g. Replay (dev)) or when splitting offline.
 */
export function extractSectionsFromText(sourceText: string): ReadonlyArray<ParsedSplitSection> {
  const cleaned = sourceText.replace(/\r\n/g, "\n").trim();
  if (cleaned.length === 0) {
    return [
      {
        title: m(msg("Section 1: Requirements & Analysis")),
        description: m(msg("Analyze the assignment requirements and key questions.")),
        prompt: "Analyze the uploaded assignment materials and address the main requirements.",
        recommendedRole: "research",
      },
      {
        title: m(msg("Section 2: Core Solution")),
        description: m(msg("Complete the main problem-solving or implementation tasks.")),
        prompt: "Produce the core solution, derivations, or implementation requested.",
        recommendedRole: "reasoning",
      },
      {
        title: m(msg("Section 3: Summary & Verification")),
        description: m(msg("Review edge cases, verify results, and write the final summary.")),
        prompt: "Verify the solution against the rubric and write a concise final summary.",
        recommendedRole: "writing",
      },
    ];
  }

  const lines = cleaned.split("\n");
  const headingPattern =
    /^(?:#{1,4}\s+|(?:Part|Section|Problem|Question|Task|Step)\s+[A-Z0-9]+[:.)\s-]+|(?:第[一二三四五六七八九十\d]+[部节题问步]|[一二三四五六七八九十]+[、.．])\s*|\d+[.)、]\s+)/i;

  const blocks: Array<{ title: string; bodyLines: string[] }> = [];
  let current: { title: string; bodyLines: string[] } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0) {
      if (current) current.bodyLines.push("");
      continue;
    }
    if (headingPattern.test(line) && line.length <= 140) {
      const normalizedTitle = line.replace(/^#{1,4}\s+/, "").trim();
      current = { title: normalizedTitle, bodyLines: [] };
      blocks.push(current);
    } else if (current) {
      current.bodyLines.push(line);
    } else {
      current = { title: "", bodyLines: [line] };
      blocks.push(current);
    }
  }

  // Filter out an untitled preamble if there are at least 2 headed sections after it.
  const meaningfulBlocks = blocks.length >= 3 && blocks[0]?.title === "" ? blocks.slice(1) : blocks;

  if (meaningfulBlocks.length >= 2) {
    return meaningfulBlocks.slice(0, 8).map((block, index) => {
      const body = block.bodyLines.join("\n").trim();
      const title =
        block.title ||
        body
          .split(/[。.!?\n]/)[0]
          ?.trim()
          .slice(0, 60) ||
        `Section ${index + 1}`;
      const prompt = body ? `${title}\n\n${body}` : title;
      return {
        title,
        description: (body || title).replace(/\s+/g, " ").slice(0, 140),
        prompt,
        recommendedRole: inferSectionRole(`${title}\n${body}`),
      };
    });
  }

  // Fall back to paragraph splitting if there are multiple paragraphs.
  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

  if (paragraphs.length >= 2) {
    return paragraphs.slice(0, 6).map((paragraph, index) => {
      const firstLine =
        paragraph
          .split(/[。.!?\n]/)[0]
          ?.trim()
          .slice(0, 60) || m(msg("Section {index}", { index: index + 1 }));
      return {
        title: m(msg("Part {index}: {title}", { index: index + 1, title: firstLine })),
        description: paragraph.replace(/\s+/g, " ").slice(0, 140),
        prompt: paragraph,
        recommendedRole: inferSectionRole(paragraph),
      };
    });
  }

  // Single block of text: create a structured 3-part breakdown around it.
  const snippet = cleaned.slice(0, 80).replace(/\s+/g, " ");
  return [
    {
      title: m(msg("Part 1: Background & Problem Breakdown")),
      description: m(msg("Outline key concepts and approach for: {snippet}", { snippet })),
      prompt: `Analyze the assignment requirements, define key terms, and outline the solution approach:\n\n${cleaned}`,
      recommendedRole: "research",
    },
    {
      title: m(msg("Part 2: Core Analysis & Solution")),
      description: m(msg("Solve the main questions, derivations, or technical implementation.")),
      prompt: `Produce the complete core solution, derivations, or implementation for the assignment:\n\n${cleaned}`,
      recommendedRole: inferSectionRole(cleaned),
    },
    {
      title: m(msg("Part 3: Review & Final Conclusion")),
      description: m(msg("Check completeness against the prompt and summarize takeaways.")),
      prompt: `Synthesize the key findings, verify edge cases, and write the final conclusion for:\n\n${cleaned}`,
      recommendedRole: "writing",
    },
  ];
}

export function parseSplitResponse(
  rawAssistantText: string,
  fallbackAssignmentText: string,
): ParsedSplitResult {
  const trimmed = rawAssistantText.trim();
  // 1. Try fenced ```json ... ``` blocks first.
  const fencedRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  for (const match of trimmed.matchAll(fencedRegex)) {
    const candidate = match[1]?.trim();
    if (!candidate) continue;
    const parsed = tryParseJsonCandidate(candidate);
    const extracted = extractSectionsFromParsedJson(parsed);
    if (extracted) return extracted;
  }

  // 2. Try raw JSON array or object slice (checking whichever outermost delimiter comes first).
  const firstBracket = trimmed.indexOf("[");
  const lastBracket = trimmed.lastIndexOf("]");
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  const candidates: string[] = [];
  const hasValidBracket = firstBracket !== -1 && lastBracket > firstBracket;
  const hasValidBrace = firstBrace !== -1 && lastBrace > firstBrace;
  if (hasValidBracket && (!hasValidBrace || firstBracket < firstBrace)) {
    candidates.push(trimmed.slice(firstBracket, lastBracket + 1));
    if (hasValidBrace) candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  } else {
    if (hasValidBrace) candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
    if (hasValidBracket) candidates.push(trimmed.slice(firstBracket, lastBracket + 1));
  }
  for (const candidate of candidates) {
    const parsed = tryParseJsonCandidate(candidate);
    const extracted = extractSectionsFromParsedJson(parsed);
    if (extracted) return extracted;
  }

  // 3. Fallback to heuristic section extraction from the assignment text (preferring original prompt).
  const source = fallbackAssignmentText.trim().length > 0 ? fallbackAssignmentText : trimmed;
  return {
    assignmentTitle: null,
    sections: extractSectionsFromText(source),
    usedFallback: true,
  };
}

/**
 * Picks a sensible default model for a section based on its role and available providers.
 * Prioritizes Codex for coding, DeepSeek (reasoner) for math/reasoning, and Antigravity/general
 * models for writing/research when those providers are ready, falling back cleanly to any ready
 * provider or the user's selected fallback.
 */
export function suggestModelForSection(
  role: TaskSplitRole,
  entries: ReadonlyArray<ProviderInstanceEntry>,
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>,
  fallbackSelection: ModelSelection | null,
): ModelSelection | null {
  const readyEntries = entries.filter(
    (entry) =>
      isProviderInstancePickerReady(entry) &&
      (modelOptionsByInstance.get(entry.instanceId)?.some((model) => !model.isUnavailable) ??
        false),
  );
  const pool = readyEntries.length > 0 ? readyEntries : entries;

  const pickFromEntry = (
    entry: ProviderInstanceEntry | undefined,
    preferredModelPattern?: RegExp,
  ): ModelSelection | null => {
    if (!entry) return null;
    const options = (modelOptionsByInstance.get(entry.instanceId) ?? []).filter(
      (model) => !model.isUnavailable,
    );
    const chosen =
      (preferredModelPattern
        ? options.find((model) => preferredModelPattern.test(model.slug))
        : undefined) ??
      options[0] ??
      entry.models[0];
    if (!chosen) return null;
    return createModelSelection(entry.instanceId, chosen.slug);
  };

  const findByDriver = (driver: string) => {
    const needle = driver.toLowerCase();
    return pool.find(
      (entry) =>
        entry.driverKind.toLowerCase() === needle ||
        entry.displayName.toLowerCase().includes(needle) ||
        entry.instanceId.toLowerCase().includes(needle),
    );
  };

  if (role === "coding") {
    const codex = pickFromEntry(findByDriver("codex"));
    if (codex) return codex;
  }
  if (role === "reasoning") {
    const deepseekReasoner = pickFromEntry(findByDriver("deepseek"), /reasoner|r1/i);
    if (deepseekReasoner) return deepseekReasoner;
    const codex = pickFromEntry(findByDriver("codex"));
    if (codex) return codex;
  }
  if (role === "writing" || role === "research") {
    const antigravity = pickFromEntry(findByDriver("antigravity"));
    if (antigravity) return antigravity;
    const deepseekChat = pickFromEntry(findByDriver("deepseek"), /chat/i);
    if (deepseekChat) return deepseekChat;
  }

  // General fallback: prefer fallbackSelection if valid, else first ready entry.
  if (fallbackSelection && fallbackSelection.model.length > 0) {
    return fallbackSelection;
  }
  return pickFromEntry(pool[0]) ?? fallbackSelection;
}

export function mergeAdjacentSections(
  sections: ReadonlyArray<TaskSplitSection>,
  firstIndex: number,
  secondIndex: number,
): ReadonlyArray<TaskSplitSection> {
  const low = Math.min(firstIndex, secondIndex);
  const high = Math.max(firstIndex, secondIndex);
  const first = sections[low];
  const second = sections[high];
  if (!first || !second || low === high) return sections;

  const merged: TaskSplitSection = {
    ...first,
    title: `${first.title} & ${second.title}`,
    description: [first.description, second.description].filter(Boolean).join(" "),
    prompt: [first.prompt, second.prompt].filter(Boolean).join("\n\n"),
    threadId: null,
    cachedOutput: "",
    lastRunAt: null,
  };

  return sections.flatMap((section, index) => {
    if (index === low) return [merged];
    if (index === high) return [];
    return [section];
  });
}

export function buildSectionRunPrompt(input: {
  readonly assignmentTitle: string;
  readonly assignmentContext: string;
  readonly section: TaskSplitSection;
  readonly sectionIndex: number;
  readonly allSections: ReadonlyArray<TaskSplitSection>;
}): string {
  const outline = input.allSections
    .map(
      (section, index) =>
        `${index + 1}. ${section.title}${index === input.sectionIndex ? "  <-- YOUR SECTION" : ""}`,
    )
    .join("\n");

  const titleHeader = input.assignmentTitle.trim()
    ? `Assignment: ${input.assignmentTitle.trim()}\n`
    : "";

  return [
    `${titleHeader}You are working on Section ${input.sectionIndex + 1} of ${input.allSections.length}: "${input.section.title}".`,
    "",
    "Overall assignment outline (other sections are handled in parallel by other models):",
    outline,
    "",
    "Your specific section instructions:",
    input.section.prompt.trim() || input.section.description.trim() || input.section.title,
    "",
    ...(input.assignmentContext.trim().length > 0
      ? ["Full assignment reference:", input.assignmentContext.trim(), ""]
      : []),
    "Please deliver a thorough, well-structured, self-contained Markdown response for your assigned section only. Match the language of the assignment.",
  ].join("\n");
}

export function extractThreadProgress(
  projection: OrchestrationV2ThreadProjection | null | undefined,
): DerivedThreadProgress {
  if (!projection) {
    return {
      status: "idle",
      outputText: "",
      errorMessage: null,
      isStreaming: false,
    };
  }

  const latestRun = projection.runs.at(-1);
  const assistantTurnItems = projection.turnItems.filter(
    (item) => item.type === "assistant_message",
  );
  const latestRunAssistantItems = latestRun
    ? assistantTurnItems.filter((item) => item.runId === latestRun.id)
    : assistantTurnItems;
  const relevantItems =
    latestRunAssistantItems.length > 0 ? latestRunAssistantItems : assistantTurnItems;

  const isStreaming = relevantItems.some((item) => item.streaming);
  const turnItemText = relevantItems
    .map((item) => item.text.trim())
    .filter((text) => text.length > 0)
    .join("\n\n");

  const fallbackMessageText =
    turnItemText.length > 0
      ? turnItemText
      : (projection.messages
          .filter((message) => message.role === "assistant")
          .at(-1)
          ?.text.trim() ?? "");

  if (!latestRun) {
    return {
      status: fallbackMessageText.length > 0 ? "completed" : "idle",
      outputText: fallbackMessageText,
      errorMessage: null,
      isStreaming: false,
    };
  }

  const runStatus = latestRun.status;
  if (runStatus === "queued" || runStatus === "preparing") {
    return {
      status: "queued",
      outputText: fallbackMessageText,
      errorMessage: null,
      isStreaming,
    };
  }
  if (runStatus === "starting" || runStatus === "running" || runStatus === "waiting") {
    return {
      status: "running",
      outputText: fallbackMessageText,
      errorMessage: null,
      isStreaming: true,
    };
  }
  if (runStatus === "completed") {
    return {
      status: "completed",
      outputText: fallbackMessageText,
      errorMessage: null,
      isStreaming: false,
    };
  }

  // interrupted / failed / cancelled / rolled_back
  let latestError: string | null = null;
  for (const item of projection.turnItems) {
    if (item.type === "error" && item.runId === latestRun.id) {
      latestError = item.failure.message;
    }
  }

  return {
    status: "failed",
    outputText: fallbackMessageText,
    errorMessage: latestError ?? m(msg("Run ended with status: {status}", { status: runStatus })),
    isStreaming: false,
  };
}

export function buildStructuredMergedAnswer(input: {
  readonly assignmentTitle: string;
  readonly sections: ReadonlyArray<{
    readonly title: string;
    readonly modelLabel: string | null;
    readonly outputText: string;
  }>;
}): string {
  const completed = input.sections.filter((section) => section.outputText.trim().length > 0);
  if (completed.length === 0) return "";

  const header = input.assignmentTitle.trim() ? `# ${input.assignmentTitle.trim()}\n\n` : "";
  const body = completed
    .map((section, index) => {
      const modelNote = section.modelLabel ? `\n\n*Model: ${section.modelLabel}*` : "";
      return `## ${index + 1}. ${section.title}${modelNote}\n\n${section.outputText.trim()}`;
    })
    .join("\n\n---\n\n");

  return `${header}${body}`.trim();
}

export function buildAiMergePrompt(input: {
  readonly assignmentTitle: string;
  readonly assignmentContext: string;
  readonly sections: ReadonlyArray<{
    readonly title: string;
    readonly outputText: string;
  }>;
}): string {
  const completed = input.sections.filter((section) => section.outputText.trim().length > 0);
  const parts = completed
    .map(
      (section, index) =>
        `### Section ${index + 1}: ${section.title}\n${section.outputText.trim()}`,
    )
    .join("\n\n");

  return [
    "You are an editor synthesizing parallel section drafts into one cohesive final homework submission.",
    "Combine all completed sections below into a single polished Markdown document:",
    "- Preserve all substantive content, code, equations, and conclusions from every section.",
    "- Harmonize terminology, formatting, and transitions between sections.",
    "- Match the language of the assignment and drafts.",
    ...(input.assignmentTitle.trim()
      ? [`- Assignment title: ${input.assignmentTitle.trim()}`]
      : []),
    "",
    ...(input.assignmentContext.trim().length > 0
      ? ["Original assignment prompt:", input.assignmentContext.trim(), ""]
      : []),
    "Completed section drafts:",
    parts,
  ].join("\n");
}
