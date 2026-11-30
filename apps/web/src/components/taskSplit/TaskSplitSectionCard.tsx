import {
  type EnvironmentId,
  type ModelSelection,
  type ProviderInstanceId,
  type ThreadId,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { T, useGT } from "gt-react";
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  CombineIcon,
  ExternalLinkIcon,
  PlayIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";

import type { ProviderInstanceEntry } from "../../providerInstances";
import { useEnvironmentThread } from "../../state/threads";
import { buildThreadRouteParams } from "../../threadRoutes";
import ChatMarkdown from "../ChatMarkdown";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import type { ModelEsque } from "../chat/providerIconUtils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import {
  extractThreadProgress,
  type TaskSplitRole,
  type TaskSplitSection,
  type TaskSplitSectionStatus,
} from "./taskSplit.logic";

function roleLabel(role: TaskSplitRole, gt: ReturnType<typeof useGT>): string {
  switch (role) {
    case "coding":
      return gt("Coding", { $context: "homework section category" });
    case "reasoning":
      return gt("Reasoning & Math", { $context: "homework section category" });
    case "writing":
      return gt("Writing", { $context: "homework section category" });
    case "research":
      return gt("Research", { $context: "homework section category" });
    default:
      return gt("General", { $context: "homework section category" });
  }
}

function statusBadgeVariant(
  status: TaskSplitSectionStatus,
): "secondary" | "info" | "success" | "error" {
  switch (status) {
    case "queued":
    case "running":
      return "info";
    case "completed":
      return "success";
    case "failed":
      return "error";
    default:
      return "secondary";
  }
}

function statusLabel(status: TaskSplitSectionStatus, gt: ReturnType<typeof useGT>): string {
  switch (status) {
    case "queued":
      return gt("Queued", { $context: "section run status" });
    case "running":
      return gt("Running", { $context: "section run status" });
    case "completed":
      return gt("Completed", { $context: "section run status" });
    case "failed":
      return gt("Failed", { $context: "section run status" });
    default:
      return gt("Ready", { $context: "section run status" });
  }
}

export interface TaskSplitSectionCardProps {
  readonly environmentId: EnvironmentId | null;
  readonly workspaceCwd: string | undefined;
  readonly section: TaskSplitSection;
  readonly index: number;
  readonly totalSections: number;
  readonly instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  readonly modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>;
  readonly fallbackSelection: ModelSelection | null;
  readonly disabled: boolean;
  readonly onUpdateTitle: (id: string, title: string) => void;
  readonly onUpdatePrompt: (id: string, prompt: string) => void;
  readonly onUpdateModel: (id: string, selection: ModelSelection) => void;
  readonly onRunSection: (id: string) => void;
  readonly onMergeWithNext: (index: number) => void;
  readonly onDelete: (id: string) => void;
  readonly onProgressSync: (input: {
    readonly sectionId: string;
    readonly status: TaskSplitSectionStatus;
    readonly outputText: string;
  }) => void;
}

export function TaskSplitSectionCard({
  environmentId,
  workspaceCwd,
  section,
  index,
  totalSections,
  instanceEntries,
  modelOptionsByInstance,
  fallbackSelection,
  disabled,
  onUpdateTitle,
  onUpdatePrompt,
  onUpdateModel,
  onRunSection,
  onMergeWithNext,
  onDelete,
  onProgressSync,
}: TaskSplitSectionCardProps) {
  const gt = useGT();
  const navigate = useNavigate();
  const [promptExpanded, setPromptExpanded] = useState(section.threadId === null);
  const [outputExpanded, setOutputExpanded] = useState(true);

  const threadState = useEnvironmentThread(environmentId, section.threadId);
  const projection = Option.getOrUndefined(threadState.data);
  const liveProgress = extractThreadProgress(projection);

  const effectiveStatus: TaskSplitSectionStatus =
    section.threadId === null
      ? section.cachedOutput.length > 0
        ? "completed"
        : "idle"
      : liveProgress.status === "idle" && section.cachedOutput.length > 0
        ? "completed"
        : liveProgress.status === "idle"
          ? "queued"
          : liveProgress.status;

  const effectiveOutput = liveProgress.outputText || section.cachedOutput;
  const activeSelection = section.modelSelection ?? section.suggestedSelection ?? fallbackSelection;
  const isRunning = effectiveStatus === "queued" || effectiveStatus === "running";
  const isSuggestedActive =
    section.suggestedSelection !== null &&
    activeSelection !== null &&
    section.suggestedSelection.instanceId === activeSelection.instanceId &&
    section.suggestedSelection.model === activeSelection.model;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs per-section live server thread projection status and output up to the task-split workspace progress summary and persisted cache
  useEffect(() => {
    onProgressSync({
      sectionId: section.id,
      status: effectiveStatus,
      outputText: effectiveOutput,
    });
  }, [effectiveOutput, effectiveStatus, onProgressSync, section.id]);

  const handleOpenThread = (threadId: ThreadId) => {
    if (!environmentId) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  };

  return (
    <article
      className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card/50 p-4 transition-colors"
      data-testid={`task-split-section-${index}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" size="sm">
          {index + 1}
        </Badge>
        <div className="min-w-48 flex-1">
          <Input
            size="sm"
            value={section.title}
            onChange={(event) => onUpdateTitle(section.id, event.target.value)}
            aria-label={gt("Section title")}
            placeholder={gt("Section title")}
          />
        </div>
        <Badge variant="secondary" size="sm">
          {roleLabel(section.recommendedRole, gt)}
        </Badge>
        <Badge variant={statusBadgeVariant(effectiveStatus)} size="sm">
          {isRunning ? <Spinner className="size-3" /> : null}
          {statusLabel(effectiveStatus, gt)}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {activeSelection ? (
            <ProviderModelPicker
              environmentId={environmentId}
              activeInstanceId={activeSelection.instanceId}
              model={activeSelection.model}
              lockedProvider={null}
              instanceEntries={instanceEntries}
              modelOptionsByInstance={modelOptionsByInstance}
              size="sm"
              disabled={disabled || isRunning}
              onOpenProviderSetup={(instanceId) => {
                if (!environmentId) return;
                void navigate({
                  to: "/settings/providers",
                  search: { environmentId, instanceId },
                });
              }}
              onInstanceModelChange={(instanceId, model) =>
                onUpdateModel(section.id, createModelSelection(instanceId, model))
              }
            />
          ) : null}
          {isSuggestedActive ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <CheckCircle2Icon className="size-3" />
              <T>Suggested default</T>
            </span>
          ) : section.suggestedSelection ? (
            <Button
              variant="ghost-muted"
              size="xs"
              disabled={disabled || isRunning}
              onClick={() => {
                if (section.suggestedSelection) {
                  onUpdateModel(section.id, section.suggestedSelection);
                }
              }}
            >
              <T>Use suggested</T>
            </Button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            size="xs"
            disabled={disabled || isRunning || !activeSelection}
            onClick={() => onRunSection(section.id)}
          >
            {section.threadId || effectiveOutput.length > 0 ? (
              <>
                <RotateCcwIcon />
                <T>Redo</T>
              </>
            ) : (
              <>
                <PlayIcon />
                <T>Run</T>
              </>
            )}
          </Button>
          {section.threadId && environmentId ? (
            <Button
              variant="ghost-muted"
              size="xs"
              onClick={() => {
                if (section.threadId) handleOpenThread(section.threadId);
              }}
            >
              <ExternalLinkIcon />
              <T>Open thread</T>
            </Button>
          ) : null}
          {index < totalSections - 1 ? (
            <Button
              variant="ghost-muted"
              size="xs"
              disabled={disabled || isRunning}
              onClick={() => onMergeWithNext(index)}
            >
              <CombineIcon />
              <T>Merge below</T>
            </Button>
          ) : null}
          <Button
            variant="ghost-destructive"
            size="icon-xs"
            disabled={disabled || isRunning}
            aria-label={gt("Delete section")}
            onClick={() => onDelete(section.id)}
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          className="inline-flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          onClick={() => setPromptExpanded((open) => !open)}
        >
          {promptExpanded ? (
            <ChevronDownIcon className="size-3.5" />
          ) : (
            <ChevronRightIcon className="size-3.5" />
          )}
          <T>Section instructions</T>
        </button>
        {promptExpanded ? (
          <Textarea
            size="sm"
            rows={3}
            value={section.prompt}
            onChange={(event) => onUpdatePrompt(section.id, event.target.value)}
            placeholder={gt("Describe what this section should solve or write...")}
          />
        ) : section.description ? (
          <p className="line-clamp-2 text-xs text-muted-foreground">{section.description}</p>
        ) : null}
      </div>

      {liveProgress.errorMessage ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs text-destructive-foreground">
          {liveProgress.errorMessage}
        </div>
      ) : null}

      {effectiveOutput.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-border/50 pt-3">
          <button
            type="button"
            className="inline-flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() => setOutputExpanded((open) => !open)}
          >
            {outputExpanded ? (
              <ChevronDownIcon className="size-3.5" />
            ) : (
              <ChevronRightIcon className="size-3.5" />
            )}
            <T>Section result</T>
          </button>
          {outputExpanded ? (
            <div className="max-h-72 overflow-y-auto rounded-lg border border-border/50 bg-background/70 px-3.5 py-2.5 text-sm">
              <ChatMarkdown
                text={effectiveOutput}
                cwd={workspaceCwd}
                isStreaming={liveProgress.isStreaming}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
