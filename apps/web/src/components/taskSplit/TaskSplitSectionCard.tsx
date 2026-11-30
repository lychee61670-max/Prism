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
  MoreHorizontalIcon,
  PencilIcon,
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
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import {
  extractThreadProgress,
  type TaskSplitSection,
  type TaskSplitSectionStatus,
} from "./taskSplit.logic";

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
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [outputExpanded, setOutputExpanded] = useState(false);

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
      className="flex flex-col gap-3.5 rounded-xl border border-border/70 bg-card/45 px-5 py-4 transition-colors"
      data-testid={`task-split-section-${index}`}
    >
      <div className="flex items-center gap-3">
        <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
          {index + 1}.
        </span>

        <div className="min-w-0 flex-1">
          <Input
            value={section.title}
            onChange={(event) => onUpdateTitle(section.id, event.target.value)}
            aria-label={gt("Section title")}
            placeholder={gt("Section title")}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pl-8">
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

          {effectiveStatus !== "idle" ? (
            <Badge variant={statusBadgeVariant(effectiveStatus)} size="sm">
              {isRunning ? <Spinner className="size-3" /> : null}
              {statusLabel(effectiveStatus, gt)}
            </Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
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

          <Menu>
            <MenuTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-sm"
                  disabled={disabled || isRunning}
                  aria-label={gt("More")}
                />
              }
            >
              <MoreHorizontalIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => setPromptExpanded((open) => !open)}>
                <PencilIcon />
                {promptExpanded ? <T>Hide instructions</T> : <T>Edit instructions</T>}
              </MenuItem>
              {section.suggestedSelection && !isSuggestedActive ? (
                <MenuItem
                  onClick={() => {
                    if (section.suggestedSelection) {
                      onUpdateModel(section.id, section.suggestedSelection);
                    }
                  }}
                >
                  <CheckCircle2Icon />
                  <T>Use suggested</T>
                </MenuItem>
              ) : null}
              {section.threadId && environmentId ? (
                <MenuItem
                  onClick={() => {
                    if (section.threadId) handleOpenThread(section.threadId);
                  }}
                >
                  <ExternalLinkIcon />
                  <T>Open thread</T>
                </MenuItem>
              ) : null}
              {index < totalSections - 1 ? (
                <MenuItem onClick={() => onMergeWithNext(index)}>
                  <CombineIcon />
                  <T>Merge below</T>
                </MenuItem>
              ) : null}
              <MenuSeparator />
              <MenuItem variant="destructive" onClick={() => onDelete(section.id)}>
                <Trash2Icon />
                <T>Delete section</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
        </div>
      </div>

      {promptExpanded ? (
        <div className="pl-7">
          <Textarea
            size="sm"
            rows={3}
            value={section.prompt}
            onChange={(event) => onUpdatePrompt(section.id, event.target.value)}
            placeholder={gt("Describe what this section should solve or write...")}
          />
        </div>
      ) : null}

      {liveProgress.errorMessage ? (
        <div className="ml-7 rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs text-destructive-foreground">
          {liveProgress.errorMessage}
        </div>
      ) : null}

      {effectiveOutput.length > 0 ? (
        <div className="ml-7 flex flex-col gap-1.5 border-t border-border/40 pt-2">
          <button
            type="button"
            className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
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
            <div className="max-h-64 overflow-y-auto rounded-lg border border-border/50 bg-background/70 px-3.5 py-2.5 text-sm">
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
