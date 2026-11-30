import { type ChatAttachment, type EnvironmentId, type ModelSelection } from "@t3tools/contracts";
import {
  parseScopedProjectKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileImageIcon,
  FileTextIcon,
  LayersIcon,
  ListTreeIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  SquareIcon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";

import { isElectron } from "~/env";
import { useScratchProject } from "../../hooks/useScratchProject";
import { usePrimarySettings } from "../../hooks/useSettings";
import { m } from "../../i18n/messages";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { cn, newMessageId, newThreadId } from "../../lib/utils";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  isProviderInstancePickerReady,
} from "../../providerInstances";
import {
  useConnectedEnvironmentIds,
  useEnvironmentProviders,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { useProjects } from "../../state/entities";
import { threadEnvironment, useEnvironmentThread } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { DEFAULT_INTERACTION_MODE, DEFAULT_RUNTIME_MODE } from "../../types";
import ChatMarkdown from "../ChatMarkdown";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { getDisplayModelName } from "../chat/providerIconUtils";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { TaskSplitSectionCard } from "./TaskSplitSectionCard";
import { prepareTaskSplitFile, uploadTaskSplitFileToEnvironment } from "./taskSplitAttachments";
import {
  buildAiMergePrompt,
  buildCombinedAssignmentContext,
  buildSectionRunPrompt,
  buildSplitPrompt,
  buildStructuredMergedAnswer,
  extractThreadProgress,
  nowIsoTimestamp,
  parseSplitResponse,
  suggestModelForSection,
  type TaskSplitSection,
  type TaskSplitSectionStatus,
} from "./taskSplit.logic";
import { useTaskSplitStore } from "./taskSplitStore";

const SCRATCH_PROJECT_VALUE = "__scratch__";

export function TaskSplitPage() {
  const gt = useGT();
  const resolveMessage = useMessages();
  const navigate = useNavigate();
  const contentArea = workspaceAreaProps("task-split", 1, gt("Task splitter"));

  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const connectedIds = useConnectedEnvironmentIds();
  const providersByEnvironment = useEnvironmentProviders();
  const allProjects = useProjects();
  const settings = usePrimarySettings();
  const { openScratchProject } = useScratchProject();

  const startThreadTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });
  const stopThreadSession = useOrchestrationCommand(threadEnvironment.stopSession, {
    reportFailure: false,
  });

  const assignmentTitle = useTaskSplitStore((s) => s.assignmentTitle);
  const assignmentText = useTaskSplitStore((s) => s.assignmentText);
  const attachments = useTaskSplitStore((s) => s.attachments);
  const targetProjectKey = useTaskSplitStore((s) => s.targetProjectKey);
  const splitterModelSelection = useTaskSplitStore((s) => s.splitterModelSelection);
  const splitThreadId = useTaskSplitStore((s) => s.splitThreadId);
  const splitUsedFallback = useTaskSplitStore((s) => s.splitUsedFallback);
  const sections = useTaskSplitStore((s) => s.sections);
  const mergeMode = useTaskSplitStore((s) => s.mergeMode);
  const mergeModelSelection = useTaskSplitStore((s) => s.mergeModelSelection);
  const mergeThreadId = useTaskSplitStore((s) => s.mergeThreadId);
  const cachedAiMergedAnswer = useTaskSplitStore((s) => s.cachedAiMergedAnswer);
  const mergeStale = useTaskSplitStore((s) => s.mergeStale);

  const setAssignmentTitle = useTaskSplitStore((s) => s.setAssignmentTitle);
  const setAssignmentText = useTaskSplitStore((s) => s.setAssignmentText);
  const addAttachments = useTaskSplitStore((s) => s.addAttachments);
  const updateAttachment = useTaskSplitStore((s) => s.updateAttachment);
  const removeAttachment = useTaskSplitStore((s) => s.removeAttachment);
  const setTargetProjectKey = useTaskSplitStore((s) => s.setTargetProjectKey);
  const setSplitterModelSelection = useTaskSplitStore((s) => s.setSplitterModelSelection);
  const setSplitThreadId = useTaskSplitStore((s) => s.setSplitThreadId);
  const applySplitSections = useTaskSplitStore((s) => s.applySplitSections);
  const addBlankSection = useTaskSplitStore((s) => s.addBlankSection);
  const updateSection = useTaskSplitStore((s) => s.updateSection);
  const deleteSection = useTaskSplitStore((s) => s.deleteSection);
  const mergeSections = useTaskSplitStore((s) => s.mergeSections);
  const setMergeMode = useTaskSplitStore((s) => s.setMergeMode);
  const setMergeModelSelection = useTaskSplitStore((s) => s.setMergeModelSelection);
  const setMergeThreadId = useTaskSplitStore((s) => s.setMergeThreadId);
  const setCachedAiMergedAnswer = useTaskSplitStore((s) => s.setCachedAiMergedAnswer);
  const resetWorkspace = useTaskSplitStore((s) => s.resetWorkspace);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rawFilesByIdRef = useRef<Map<string, File>>(new Map());

  const [dragActive, setDragActive] = useState(false);
  const [isSplittingRequest, setIsSplittingRequest] = useState(false);
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [isStartingMerge, setIsStartingMerge] = useState(false);
  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const [sectionStatusById, setSectionStatusById] = useState<
    Readonly<Record<string, TaskSplitSectionStatus>>
  >({});

  const visibleProjects = allProjects.filter((project) => !isScratchProject(project, null));
  const selectedProjectRef = targetProjectKey ? parseScopedProjectKey(targetProjectKey) : null;
  const selectedProject =
    selectedProjectRef !== null
      ? (allProjects.find(
          (project) =>
            project.environmentId === selectedProjectRef.environmentId &&
            project.id === selectedProjectRef.projectId,
        ) ?? null)
      : (visibleProjects[0] ?? null);

  const activeEnvironmentId: EnvironmentId | null =
    selectedProject?.environmentId ?? primaryEnvironmentId ?? connectedIds[0] ?? null;

  const providers =
    (activeEnvironmentId ? providersByEnvironment.get(activeEnvironmentId) : undefined) ?? [];
  const instanceEntries = applyProviderInstanceSettings(
    deriveProviderInstanceEntries(providers),
    settings,
    selectedProject?.id ?? null,
  );
  const modelOptionsByInstance = getCustomModelOptionsByInstance(settings, providers);

  const readyEntry =
    instanceEntries.find(
      (entry) =>
        isProviderInstancePickerReady(entry) &&
        (modelOptionsByInstance.get(entry.instanceId)?.some((model) => !model.isUnavailable) ??
          false),
    ) ?? instanceEntries[0];
  const readyModelSlug =
    (readyEntry
      ? (modelOptionsByInstance.get(readyEntry.instanceId)?.find((model) => !model.isUnavailable)
          ?.slug ?? readyEntry.models[0]?.slug)
      : undefined) ?? null;
  const defaultSelection: ModelSelection | null =
    readyEntry && readyModelSlug
      ? { instanceId: readyEntry.instanceId, model: readyModelSlug }
      : null;

  const activeSplitterSelection = splitterModelSelection ?? defaultSelection;
  const activeMergeSelection = mergeModelSelection ?? defaultSelection;

  // Watch splitter thread until completion, then parse sections automatically.
  const splitThreadState = useEnvironmentThread(activeEnvironmentId, splitThreadId);
  const splitProjection = Option.getOrUndefined(splitThreadState.data);
  const {
    status: splitStatus,
    outputText: splitOutputText,
    errorMessage: splitErrorMessage,
  } = extractThreadProgress(splitProjection);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies the completed server splitter thread output into persisted sections and shows an error toast on failure
  useEffect(() => {
    if (!splitThreadId) return;
    if (splitStatus === "completed") {
      const combined = buildCombinedAssignmentContext(assignmentText, attachments);
      const parsed = parseSplitResponse(splitOutputText, combined);
      applySplitSections({
        assignmentTitle: parsed.assignmentTitle,
        usedFallback: parsed.usedFallback,
        sections: parsed.sections.map((section) => ({
          ...section,
          suggestedSelection: suggestModelForSection(
            section.recommendedRole,
            instanceEntries,
            modelOptionsByInstance,
            activeSplitterSelection,
          ),
        })),
      });
    } else if (splitStatus === "failed") {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Could not split assignment")),
          description: splitErrorMessage ?? m(msg("The splitter model returned an error.")),
        }),
      );
      setSplitThreadId(null);
    }
  }, [
    activeSplitterSelection,
    applySplitSections,
    assignmentText,
    attachments,
    instanceEntries,
    modelOptionsByInstance,
    setSplitThreadId,
    splitErrorMessage,
    splitOutputText,
    splitStatus,
    splitThreadId,
  ]);

  // Watch AI merge thread and sync its output when completed.
  const mergeThreadState = useEnvironmentThread(activeEnvironmentId, mergeThreadId);
  const mergeProjection = Option.getOrUndefined(mergeThreadState.data);
  const mergeProgress = extractThreadProgress(mergeProjection);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- caches the completed AI merge thread output into the persisted Zustand store
  useEffect(() => {
    if (!mergeThreadId) return;
    if (mergeProgress.status === "completed" && mergeProgress.outputText.length > 0) {
      if (mergeProgress.outputText !== cachedAiMergedAnswer) {
        setCachedAiMergedAnswer(mergeProgress.outputText);
      }
    }
  }, [
    cachedAiMergedAnswer,
    mergeProgress.outputText,
    mergeProgress.status,
    mergeThreadId,
    setCachedAiMergedAnswer,
  ]);

  const isSplitting =
    isSplittingRequest ||
    (splitThreadId !== null &&
      (splitStatus === "idle" || splitStatus === "queued" || splitStatus === "running"));

  const isAiMerging =
    isStartingMerge ||
    (mergeThreadId !== null &&
      (mergeProgress.status === "idle" ||
        mergeProgress.status === "queued" ||
        mergeProgress.status === "running"));

  const ensureTargetProject = async () => {
    if (selectedProject) return selectedProject;
    if (!activeEnvironmentId) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("No connected environment")),
          description: m(msg("Connect a Prism server before running tasks.")),
        }),
      );
      return null;
    }
    const scratch = await openScratchProject(
      activeEnvironmentId,
      m(msg("Could not prepare workspace for task split")),
    );
    if (scratch) {
      setTargetProjectKey(
        `${scratch.environmentId}:${scopeProjectRef(scratch.environmentId, scratch.id).projectId}`,
      );
    }
    return scratch;
  };

  const ensureUploadedAttachments = async (
    environmentId: EnvironmentId,
  ): Promise<ReadonlyArray<ChatAttachment>> => {
    const uploaded: ChatAttachment[] = [];
    for (const item of attachments) {
      if (item.uploadedAttachment) {
        uploaded.push(item.uploadedAttachment);
        continue;
      }
      if (item.kind === "text") {
        // Text files are already inlined in the prompt context.
        continue;
      }
      const rawFile = rawFilesByIdRef.current.get(item.id);
      if (!rawFile) continue;
      const result = await uploadTaskSplitFileToEnvironment({
        environmentId,
        item,
        file: rawFile,
      });
      if (result) {
        updateAttachment(item.id, { uploadedAttachment: result });
        uploaded.push(result);
      }
    }
    return uploaded;
  };

  const handleFilesSelected = async (fileList: FileList | ReadonlyArray<File>) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const preparedItems = [];
    for (const file of files) {
      const result = await prepareTaskSplitFile(file).then(
        (ok) => ({ ok: true as const, value: ok }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      if (!result.ok) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: m(msg("Could not add file")),
            description:
              result.error instanceof Error
                ? result.error.message
                : m(msg("Unsupported file format.")),
          }),
        );
        continue;
      }
      rawFilesByIdRef.current.set(result.value.item.id, result.value.rawFile);
      preparedItems.push(result.value.item);
    }
    if (preparedItems.length > 0) {
      addAttachments(preparedItems);
      if (assignmentTitle.trim().length === 0 && preparedItems[0]) {
        const baseName = preparedItems[0].name.replace(/\.[^.]+$/, "");
        setAssignmentTitle(baseName);
      }
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      void handleFilesSelected(event.target.files);
    }
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files.length > 0) {
      void handleFilesSelected(event.dataTransfer.files);
    }
  };

  const handleSplitAssignment = async () => {
    const combinedContext = buildCombinedAssignmentContext(assignmentText, attachments);
    if (combinedContext.length === 0 && attachments.length === 0) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Add assignment requirements first")),
          description: m(msg("Paste the assignment text or upload a text, PDF, or image file.")),
        }),
      );
      return;
    }
    if (!activeSplitterSelection) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("No model available")),
          description: m(msg("Enable a provider in Settings → Providers to split assignments.")),
        }),
      );
      return;
    }

    setIsSplittingRequest(true);
    const project = await ensureTargetProject();
    if (!project) {
      setIsSplittingRequest(false);
      return;
    }
    const uploadedAttachments = await ensureUploadedAttachments(project.environmentId);
    const threadId = newThreadId();
    const createdAt = nowIsoTimestamp();
    const prompt = buildSplitPrompt({
      assignmentTitle,
      assignmentText,
      attachments,
    });
    const splitTitle = assignmentTitle.trim()
      ? `Split: ${assignmentTitle.trim()}`
      : "Split assignment";

    const result = await startThreadTurn({
      environmentId: project.environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: prompt,
          attachments: [...uploadedAttachments],
        },
        modelSelection: activeSplitterSelection,
        titleSeed: splitTitle,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: splitTitle,
            modelSelection: activeSplitterSelection,
            runtimeMode: DEFAULT_RUNTIME_MODE,
            interactionMode: DEFAULT_INTERACTION_MODE,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });
    setIsSplittingRequest(false);

    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Failed to start task splitting")),
          description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
        }),
      );
      return;
    }
    setSplitThreadId(threadId);
  };

  const runSingleSection = async (
    section: TaskSplitSection,
    sectionIndex: number,
    allSectionsSnapshot: ReadonlyArray<TaskSplitSection>,
  ): Promise<boolean> => {
    const selection = section.modelSelection ?? section.suggestedSelection ?? defaultSelection;
    if (!selection) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Pick a model for this section")),
        }),
      );
      return false;
    }
    const project = await ensureTargetProject();
    if (!project) return false;

    const uploadedAttachments = await ensureUploadedAttachments(project.environmentId);
    const threadId = newThreadId();
    const createdAt = nowIsoTimestamp();
    const combinedContext = buildCombinedAssignmentContext(assignmentText, attachments);
    const prompt = buildSectionRunPrompt({
      assignmentTitle,
      assignmentContext: combinedContext,
      section,
      sectionIndex,
      allSections: allSectionsSnapshot,
    });
    const threadTitle = assignmentTitle.trim()
      ? `${assignmentTitle.trim()}: ${section.title}`
      : section.title;

    updateSection(section.id, {
      threadId,
      cachedOutput: "",
      lastRunAt: createdAt,
    });

    const result = await startThreadTurn({
      environmentId: project.environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: prompt,
          attachments: [...uploadedAttachments],
        },
        modelSelection: selection,
        titleSeed: threadTitle,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: threadTitle,
            modelSelection: selection,
            runtimeMode: DEFAULT_RUNTIME_MODE,
            interactionMode: DEFAULT_INTERACTION_MODE,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });

    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Could not start section")),
          description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
        }),
      );
      updateSection(section.id, { threadId: null });
      return false;
    }
    return true;
  };

  const handleRunSingleSection = (sectionId: string) => {
    const index = sections.findIndex((item) => item.id === sectionId);
    const target = sections[index];
    if (!target) return;
    void runSingleSection(target, index, sections);
  };

  const handleRunAllSections = async () => {
    if (sections.length === 0) return;
    setIsRunningAll(true);
    const results = await Promise.all(
      sections.map((section, index) => runSingleSection(section, index, sections)),
    );
    setIsRunningAll(false);
    const startedCount = results.filter(Boolean).length;
    if (startedCount > 0) {
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: m(
            msg(
              "{count, plural, one {Started {count} section thread} other {Started {count} section threads in parallel}}",
              { count: startedCount },
            ),
          ),
        }),
      );
    }
  };

  const handleStopAllRunning = async () => {
    if (!activeEnvironmentId) return;
    const runningThreadIds = sections.flatMap((section) => {
      const status = sectionStatusById[section.id];
      if ((status === "queued" || status === "running") && section.threadId) {
        return [section.threadId];
      }
      return [];
    });
    await Promise.all(
      runningThreadIds.map((threadId) =>
        stopThreadSession({
          environmentId: activeEnvironmentId,
          input: { threadId },
        }),
      ),
    );
  };

  const handleSectionProgressSync = ({
    sectionId,
    status,
    outputText,
  }: {
    readonly sectionId: string;
    readonly status: TaskSplitSectionStatus;
    readonly outputText: string;
  }) => {
    setSectionStatusById((prev) =>
      prev[sectionId] === status ? prev : { ...prev, [sectionId]: status },
    );
    const existing = useTaskSplitStore.getState().sections.find((item) => item.id === sectionId);
    if (existing && outputText.length > 0 && existing.cachedOutput !== outputText) {
      updateSection(sectionId, { cachedOutput: outputText });
    }
  };

  const completedCount = sections.filter((section) => {
    const status = sectionStatusById[section.id];
    return status === "completed" || (status === undefined && section.cachedOutput.length > 0);
  }).length;
  const activeRunCount = sections.filter((section) => {
    const status = sectionStatusById[section.id];
    return status === "queued" || status === "running";
  }).length;
  const progressPercent =
    sections.length > 0 ? Math.round((completedCount / sections.length) * 100) : 0;

  const modelLabelForSelection = (selection: ModelSelection | null): string | null => {
    if (!selection) return null;
    const entry = instanceEntries.find(
      (candidate) => candidate.instanceId === selection.instanceId,
    );
    const matchedModel = (modelOptionsByInstance.get(selection.instanceId) ?? []).find(
      (candidate) => candidate.slug === selection.model,
    );
    const modelName = matchedModel ? getDisplayModelName(matchedModel) : selection.model;
    return entry ? `${entry.displayName} · ${modelName}` : modelName;
  };

  const structuredMergedAnswer = buildStructuredMergedAnswer({
    assignmentTitle,
    sections: sections.map((section) => ({
      title: section.title,
      modelLabel: modelLabelForSelection(section.modelSelection ?? section.suggestedSelection),
      outputText: section.cachedOutput,
    })),
  });

  const activeAiMergedAnswer = mergeProgress.outputText || cachedAiMergedAnswer;
  const displayedMergedAnswer =
    mergeMode === "ai" && activeAiMergedAnswer.length > 0
      ? activeAiMergedAnswer
      : structuredMergedAnswer;

  const handleAiMerge = async () => {
    if (completedCount === 0 || !activeMergeSelection) return;
    setIsStartingMerge(true);
    const project = await ensureTargetProject();
    if (!project) {
      setIsStartingMerge(false);
      return;
    }
    const threadId = newThreadId();
    const createdAt = nowIsoTimestamp();
    const prompt = buildAiMergePrompt({
      assignmentTitle,
      assignmentContext: buildCombinedAssignmentContext(assignmentText, attachments),
      sections: sections.map((section) => ({
        title: section.title,
        outputText: section.cachedOutput,
      })),
    });
    const mergeTitle = assignmentTitle.trim()
      ? `Merged: ${assignmentTitle.trim()}`
      : "Merged assignment";

    setMergeMode("ai");
    const result = await startThreadTurn({
      environmentId: project.environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: prompt,
          attachments: [],
        },
        modelSelection: activeMergeSelection,
        titleSeed: mergeTitle,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: mergeTitle,
            modelSelection: activeMergeSelection,
            runtimeMode: DEFAULT_RUNTIME_MODE,
            interactionMode: DEFAULT_INTERACTION_MODE,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });
    setIsStartingMerge(false);

    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Failed to start AI merge")),
          description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
        }),
      );
      return;
    }
    setMergeThreadId(threadId);
  };

  const handleCopyMergedAnswer = async () => {
    if (!displayedMergedAnswer) return;
    await navigator.clipboard.writeText(displayedMergedAnswer).then(
      () => {
        setCopiedAnswer(true);
        window.setTimeout(() => setCopiedAnswer(false), 1800);
      },
      () => {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: m(msg("Could not copy to clipboard")),
          }),
        );
      },
    );
  };

  const handleDownloadMergedAnswer = () => {
    if (!displayedMergedAnswer) return;
    const filenameBase = (assignmentTitle.trim() || "assignment-answer")
      .replace(/[^\p{L}\p{N}_-]+/gu, "-")
      .replace(/^-+|-+$/g, "");
    const blob = new Blob([displayedMergedAnswer], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filenameBase || "assignment-answer"}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const projectSelectValue = selectedProject
    ? `${selectedProject.environmentId}:${selectedProject.id}`
    : SCRATCH_PROJECT_VALUE;

  const projectLabel = selectedProject
    ? selectedProject.title
    : gt("Scratch workspace (no project)");

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
        <WorkspacePageHeader
          electron={isElectron}
          className="justify-between border-b border-border/60"
        >
          <WorkspaceBreadcrumb ariaLabel={gt("Task splitter")}>
            <WorkspaceBreadcrumbItem>
              <ListTreeIcon className="size-4 text-muted-foreground" />
              <WorkspaceBreadcrumbText>
                <T>Task splitter</T>
              </WorkspaceBreadcrumbText>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>

          <div className="flex items-center gap-2">
            {sections.length > 0 ? (
              <Badge
                variant={completedCount === sections.length ? "success" : "secondary"}
                size="sm"
              >
                {gt("{completed} / {total} completed", {
                  completed: completedCount,
                  total: sections.length,
                })}
              </Badge>
            ) : null}
            <Button
              variant="ghost-muted"
              size="xs"
              disabled={isSplitting || activeRunCount > 0}
              onClick={() => {
                rawFilesByIdRef.current.clear();
                setSectionStatusById({});
                resetWorkspace();
              }}
            >
              <RotateCcwIcon />
              <T>New split</T>
            </Button>
          </div>
        </WorkspacePageHeader>

        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer width="wide">
            {/* Step 1: Assignment Input */}
            <section className="flex flex-col gap-4 rounded-xl border border-border/70 bg-card/40 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h1 className="text-base font-semibold tracking-tight text-foreground">
                    <T>Split an assignment across models</T>
                  </h1>
                  <p className="text-xs text-muted-foreground">
                    <T>
                      Upload your prompt, PDF, or screenshot. A model breaks it into sections so you
                      can assign different models to work in parallel and merge the results.
                    </T>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Select
                    value={projectSelectValue}
                    onValueChange={(value) => {
                      if (!value || value === SCRATCH_PROJECT_VALUE) {
                        setTargetProjectKey(null);
                      } else {
                        setTargetProjectKey(value);
                      }
                    }}
                  >
                    <SelectTrigger size="sm" aria-label={gt("Target workspace")}>
                      <SelectValue>{projectLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {visibleProjects.map((project) => (
                        <SelectItem
                          key={`${project.environmentId}:${project.id}`}
                          value={`${project.environmentId}:${project.id}`}
                        >
                          {project.title}
                        </SelectItem>
                      ))}
                      <SelectItem value={SCRATCH_PROJECT_VALUE}>
                        <T>Scratch workspace (no project)</T>
                      </SelectItem>
                    </SelectPopup>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <Input
                  size="sm"
                  value={assignmentTitle}
                  onChange={(event) => setAssignmentTitle(event.target.value)}
                  placeholder={gt("Assignment title (optional, e.g. Algorithms Homework 3)")}
                  aria-label={gt("Assignment title")}
                />

                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  className={cn(
                    "flex flex-col gap-2.5 rounded-lg border border-dashed p-3 transition-colors",
                    dragActive
                      ? "border-primary bg-primary/5"
                      : "border-border/70 bg-background/40",
                  )}
                >
                  <Textarea
                    rows={5}
                    value={assignmentText}
                    onChange={(event) => setAssignmentText(event.target.value)}
                    placeholder={gt(
                      "Paste the assignment requirements, questions, or rubric here, or drop text, Markdown, PDF, or image files...",
                    )}
                    aria-label={gt("Assignment requirements")}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept=".txt,.md,.markdown,.csv,.json,.pdf,image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={handleFileInputChange}
                      />
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <UploadIcon />
                        <T>Upload text, PDF, or image</T>
                      </Button>

                      {attachments.map((item) => (
                        <span
                          key={item.id}
                          className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-foreground"
                        >
                          {item.kind === "image" ? (
                            item.previewUrl ? (
                              <img
                                src={item.previewUrl}
                                alt={item.name}
                                className="size-4 rounded-xs object-cover"
                              />
                            ) : (
                              <FileImageIcon className="size-3.5 text-muted-foreground" />
                            )
                          ) : (
                            <FileTextIcon className="size-3.5 text-muted-foreground" />
                          )}
                          <span className="max-w-40 truncate">{item.name}</span>
                          <span className="text-muted-foreground">
                            {formatAttachmentSize(item.sizeBytes, resolveMessage)}
                          </span>
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground"
                            aria-label={gt("Remove attachment")}
                            onClick={() => {
                              rawFilesByIdRef.current.delete(item.id);
                              removeAttachment(item.id);
                            }}
                          >
                            <XIcon className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeSplitterSelection ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-muted-foreground">
                            <T>Splitter:</T>
                          </span>
                          <ProviderModelPicker
                            environmentId={activeEnvironmentId}
                            activeInstanceId={activeSplitterSelection.instanceId}
                            model={activeSplitterSelection.model}
                            lockedProvider={null}
                            instanceEntries={instanceEntries}
                            modelOptionsByInstance={modelOptionsByInstance}
                            size="sm"
                            disabled={isSplitting}
                            onOpenProviderSetup={(instanceId) => {
                              if (!activeEnvironmentId) return;
                              void navigate({
                                to: "/settings/providers",
                                search: { environmentId: activeEnvironmentId, instanceId },
                              });
                            }}
                            onInstanceModelChange={(instanceId, model) =>
                              setSplitterModelSelection({ instanceId, model })
                            }
                          />
                        </div>
                      ) : null}

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isSplitting}
                        onClick={() => addBlankSection(defaultSelection)}
                      >
                        <PlusIcon />
                        <T>Add section</T>
                      </Button>

                      <Button
                        size="sm"
                        disabled={isSplitting || !activeSplitterSelection}
                        onClick={() => void handleSplitAssignment()}
                      >
                        {isSplitting ? <Spinner className="size-3.5" /> : <ListTreeIcon />}
                        {isSplitting ? <T>Splitting...</T> : <T>Split into sections</T>}
                      </Button>
                    </div>
                  </div>
                </div>

                {isSplitting && splitThreadId && activeEnvironmentId ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-2">
                      <Spinner className="size-3.5" />
                      <T>Analyzing assignment and splitting into sections...</T>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost-muted"
                        size="xs"
                        onClick={() =>
                          void navigate({
                            to: "/$environmentId/$threadId",
                            params: buildThreadRouteParams(
                              scopeThreadRef(activeEnvironmentId, splitThreadId),
                            ),
                          })
                        }
                      >
                        <ExternalLinkIcon />
                        <T>Inspect thread</T>
                      </Button>
                      <Button
                        variant="ghost-muted"
                        size="xs"
                        onClick={() => setSplitThreadId(null)}
                      >
                        <T>Cancel</T>
                      </Button>
                    </div>
                  </div>
                ) : null}

                {splitUsedFallback && sections.length > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <T>
                      Sections were extracted from the assignment structure. Feel free to rename,
                      merge, delete, or refine instructions before running.
                    </T>
                  </p>
                ) : null}
              </div>
            </section>

            {/* Step 2: Sections & Parallel Execution */}
            {sections.length > 0 ? (
              <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-foreground">
                        <T>Sections</T>
                      </h2>
                      <Badge variant="secondary" size="sm">
                        {sections.length}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        Pick a model for each section, edit or merge sections, then run them in
                        parallel as separate threads.
                      </T>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isRunningAll}
                      onClick={() => addBlankSection(defaultSelection)}
                    >
                      <PlusIcon />
                      <T>Add section</T>
                    </Button>
                    {activeRunCount > 0 ? (
                      <Button
                        variant="destructive-outline"
                        size="sm"
                        onClick={() => void handleStopAllRunning()}
                      >
                        <SquareIcon />
                        <T>Stop running</T>
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      disabled={isRunningAll || activeRunCount > 0 || sections.length === 0}
                      onClick={() => void handleRunAllSections()}
                    >
                      {isRunningAll || activeRunCount > 0 ? (
                        <Spinner className="size-3.5" />
                      ) : (
                        <PlayIcon />
                      )}
                      {gt(
                        "{count, plural, one {Run {count} section} other {Run {count} sections in parallel}}",
                        { count: sections.length },
                      )}
                    </Button>
                  </div>
                </div>

                {/* Overall progress bar */}
                {activeRunCount > 0 || completedCount > 0 ? (
                  <div className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-card/30 px-3.5 py-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">
                        {activeRunCount > 0
                          ? gt("{running} running · {completed} of {total} completed", {
                              running: activeRunCount,
                              completed: completedCount,
                              total: sections.length,
                            })
                          : gt("{completed} of {total} sections completed", {
                              completed: completedCount,
                              total: sections.length,
                            })}
                      </span>
                      <span className="font-mono text-foreground tabular-nums">
                        {progressPercent}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary transition-[width] duration-300"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-col gap-3">
                  {sections.map((section, index) => (
                    <TaskSplitSectionCard
                      key={section.id}
                      environmentId={activeEnvironmentId}
                      workspaceCwd={selectedProject?.workspaceRoot}
                      section={section}
                      index={index}
                      totalSections={sections.length}
                      instanceEntries={instanceEntries}
                      modelOptionsByInstance={modelOptionsByInstance}
                      fallbackSelection={defaultSelection}
                      disabled={isSplitting || isRunningAll}
                      onUpdateTitle={(id, title) => updateSection(id, { title })}
                      onUpdatePrompt={(id, prompt) => updateSection(id, { prompt })}
                      onUpdateModel={(id, modelSelection) => updateSection(id, { modelSelection })}
                      onRunSection={handleRunSingleSection}
                      onMergeWithNext={(idx) => mergeSections(idx, idx + 1)}
                      onDelete={deleteSection}
                      onProgressSync={handleSectionProgressSync}
                    />
                  ))}
                </div>
              </section>
            ) : (
              <div className="rounded-xl border border-border/60 bg-card/20 py-10">
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ListTreeIcon />
                    </EmptyMedia>
                    <EmptyTitle>
                      <T>No sections yet</T>
                    </EmptyTitle>
                    <EmptyDescription>
                      <T>
                        Paste your assignment above and click Split into sections, or add sections
                        manually to assign different models to each part.
                      </T>
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            )}

            {/* Step 3: Merged Final Answer */}
            {completedCount > 0 ? (
              <section
                className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-5"
                data-testid="task-split-merged-answer"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-foreground">
                        <T>Merged final answer</T>
                      </h2>
                      {mergeStale && mergeMode === "ai" ? (
                        <Badge variant="warning" size="sm">
                          <T>Sections updated</T>
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        Combined from <Var>{completedCount}</Var> completed section(s). Redo any
                        section above to refresh its part.
                      </T>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <ToggleGroup
                      value={[mergeMode]}
                      onValueChange={(next) => {
                        const mode = next[0];
                        if (mode === "structured" || mode === "ai") {
                          setMergeMode(mode);
                        }
                      }}
                    >
                      <Toggle value="structured" size="sm">
                        <T>Combined</T>
                      </Toggle>
                      <Toggle value="ai" size="sm">
                        <T>AI polished</T>
                      </Toggle>
                    </ToggleGroup>

                    {activeMergeSelection ? (
                      <ProviderModelPicker
                        environmentId={activeEnvironmentId}
                        activeInstanceId={activeMergeSelection.instanceId}
                        model={activeMergeSelection.model}
                        lockedProvider={null}
                        instanceEntries={instanceEntries}
                        modelOptionsByInstance={modelOptionsByInstance}
                        size="sm"
                        disabled={isAiMerging}
                        onInstanceModelChange={(instanceId, model) =>
                          setMergeModelSelection({ instanceId, model })
                        }
                      />
                    ) : null}

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isAiMerging || !activeMergeSelection}
                      onClick={() => void handleAiMerge()}
                    >
                      {isAiMerging ? <Spinner className="size-3.5" /> : <LayersIcon />}
                      <T>Polish with model</T>
                    </Button>

                    {mergeThreadId && activeEnvironmentId ? (
                      <Button
                        variant="ghost-muted"
                        size="xs"
                        onClick={() =>
                          void navigate({
                            to: "/$environmentId/$threadId",
                            params: buildThreadRouteParams(
                              scopeThreadRef(activeEnvironmentId, mergeThreadId),
                            ),
                          })
                        }
                      >
                        <ExternalLinkIcon />
                        <T>Merge thread</T>
                      </Button>
                    ) : null}

                    <Button
                      variant="outline"
                      size="xs"
                      disabled={!displayedMergedAnswer}
                      onClick={() => void handleCopyMergedAnswer()}
                    >
                      {copiedAnswer ? <CheckIcon /> : <CopyIcon />}
                      {copiedAnswer ? <T>Copied</T> : <T>Copy Markdown</T>}
                    </Button>

                    <Button
                      variant="outline"
                      size="xs"
                      disabled={!displayedMergedAnswer}
                      onClick={handleDownloadMergedAnswer}
                    >
                      <DownloadIcon />
                      <T>Download .md</T>
                    </Button>
                  </div>
                </div>

                <div className="max-h-[32rem] overflow-y-auto rounded-lg border border-border/60 bg-background/80 p-4 text-sm">
                  {displayedMergedAnswer ? (
                    <ChatMarkdown
                      text={displayedMergedAnswer}
                      cwd={selectedProject?.workspaceRoot}
                      isStreaming={mergeMode === "ai" && mergeProgress.isStreaming}
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      <T>Generating polished merged answer...</T>
                    </p>
                  )}
                </div>
              </section>
            ) : null}
          </WorkspacePageContainer>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
