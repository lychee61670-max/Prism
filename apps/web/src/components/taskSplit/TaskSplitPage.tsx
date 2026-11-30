import {
  type ChatAttachment,
  type EnvironmentId,
  type ModelSelection,
  type ThreadId,
} from "@t3tools/contracts";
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
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileImageIcon,
  FileTextIcon,
  FolderIcon,
  LayersIcon,
  ListTreeIcon,
  MoreHorizontalIcon,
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
import { DEFAULT_INTERACTION_MODE } from "../../types";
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
import { Input } from "../ui/input";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { stackedThreadToast, toastManager } from "../ui/toast";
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
import { useTaskSplitStore, type TaskSplitStep } from "./taskSplitStore";

const SCRATCH_PROJECT_VALUE = "__scratch__";

function TaskSplitSectionObserver({
  environmentId,
  sectionId,
  threadId,
  cachedOutput,
  onProgressSync,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly sectionId: string;
  readonly threadId: ThreadId;
  readonly cachedOutput: string;
  readonly onProgressSync: (input: {
    readonly sectionId: string;
    readonly status: TaskSplitSectionStatus;
    readonly outputText: string;
  }) => void;
}) {
  const threadState = useEnvironmentThread(environmentId, threadId);
  const projection = Option.getOrUndefined(threadState.data);
  const progress = extractThreadProgress(projection);
  const effectiveStatus: TaskSplitSectionStatus =
    progress.status === "idle" && cachedOutput.length > 0 ? "completed" : progress.status;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps running section outputs synced into the merged answer while Step 2 cards are unmounted
  useEffect(() => {
    onProgressSync({
      sectionId,
      status: effectiveStatus,
      outputText: progress.outputText,
    });
  }, [effectiveStatus, onProgressSync, progress.outputText, sectionId]);

  return null;
}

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
  const interruptThreadTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const stopThreadSession = useOrchestrationCommand(threadEnvironment.stopSession, {
    reportFailure: false,
  });

  const step = useTaskSplitStore((s) => s.step);
  const assignmentTitle = useTaskSplitStore((s) => s.assignmentTitle);
  const assignmentText = useTaskSplitStore((s) => s.assignmentText);
  const attachments = useTaskSplitStore((s) => s.attachments);
  const targetProjectKey = useTaskSplitStore((s) => s.targetProjectKey);
  const splitterModelSelection = useTaskSplitStore((s) => s.splitterModelSelection);
  const splitThreadId = useTaskSplitStore((s) => s.splitThreadId);
  const sections = useTaskSplitStore((s) => s.sections);
  const mergeMode = useTaskSplitStore((s) => s.mergeMode);
  const mergeModelSelection = useTaskSplitStore((s) => s.mergeModelSelection);
  const mergeThreadId = useTaskSplitStore((s) => s.mergeThreadId);
  const cachedAiMergedAnswer = useTaskSplitStore((s) => s.cachedAiMergedAnswer);
  const mergeStale = useTaskSplitStore((s) => s.mergeStale);

  const setStep = useTaskSplitStore((s) => s.setStep);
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
  const isExplicitScratch = targetProjectKey === SCRATCH_PROJECT_VALUE;
  const selectedProjectRef =
    targetProjectKey && !isExplicitScratch ? parseScopedProjectKey(targetProjectKey) : null;
  const selectedProject = isExplicitScratch
    ? null
    : selectedProjectRef !== null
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

  // Watch splitter thread until completion, then parse sections and advance to Step 2.
  const splitThreadState = useEnvironmentThread(activeEnvironmentId, splitThreadId);
  const splitProjection = Option.getOrUndefined(splitThreadState.data);
  const {
    status: splitStatus,
    outputText: splitOutputText,
    errorMessage: splitErrorMessage,
  } = extractThreadProgress(splitProjection);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies the completed server splitter thread output into persisted sections, advances to step 2, and shows an error toast on failure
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

  const handleSelectWorkspace = (nextProjectKey: string) => {
    const nextRef =
      nextProjectKey !== SCRATCH_PROJECT_VALUE ? parseScopedProjectKey(nextProjectKey) : null;
    const nextEnvId = nextRef?.environmentId ?? primaryEnvironmentId ?? connectedIds[0] ?? null;
    if (nextEnvId && activeEnvironmentId && nextEnvId !== activeEnvironmentId) {
      // Clear server-scoped thread references when switching to a different environment.
      setSplitThreadId(null);
      setMergeThreadId(null);
      for (const section of sections) {
        if (section.threadId) {
          updateSection(section.id, { threadId: null });
        }
      }
      setSectionStatusById({});
    }
    setTargetProjectKey(nextProjectKey);
  };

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

  const handleCancelSplit = async () => {
    const currentSplitThreadId = splitThreadId;
    setSplitThreadId(null);
    if (currentSplitThreadId && activeEnvironmentId) {
      await Promise.all([
        interruptThreadTurn({
          environmentId: activeEnvironmentId,
          input: { threadId: currentSplitThreadId },
        }),
        stopThreadSession({
          environmentId: activeEnvironmentId,
          input: { threadId: currentSplitThreadId },
        }),
      ]);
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
      const parsed = parseSplitResponse("", combinedContext);
      applySplitSections({
        assignmentTitle: parsed.assignmentTitle,
        usedFallback: true,
        sections: parsed.sections.map((section) => ({
          ...section,
          suggestedSelection: null,
        })),
      });
      return;
    }

    setIsSplittingRequest(true);
    const project = await ensureTargetProject();
    if (!project) {
      setIsSplittingRequest(false);
      return;
    }
    const runtimeMode = resolveProjectSettings(settings, project.id).settings.defaultRuntimeMode;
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
        runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: splitTitle,
            modelSelection: activeSplitterSelection,
            runtimeMode,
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

    const runtimeMode = resolveProjectSettings(settings, project.id).settings.defaultRuntimeMode;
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
        runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: threadTitle,
            modelSelection: selection,
            runtimeMode,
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
      runningThreadIds.flatMap((threadId) => [
        interruptThreadTurn({
          environmentId: activeEnvironmentId,
          input: { threadId },
        }),
        stopThreadSession({
          environmentId: activeEnvironmentId,
          input: { threadId },
        }),
      ]),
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
    if (!existing) return;
    if (status === "failed") {
      if (existing.cachedOutput.length > 0) {
        updateSection(sectionId, { cachedOutput: "" });
      }
      return;
    }
    if (outputText.length > 0 && existing.cachedOutput !== outputText) {
      updateSection(sectionId, { cachedOutput: outputText });
    }
  };

  const isSectionCompleted = (section: TaskSplitSection): boolean => {
    const status = sectionStatusById[section.id];
    if (status !== undefined) return status === "completed";
    return section.cachedOutput.length > 0;
  };

  const completedSections = sections.filter(isSectionCompleted);
  const completedCount = completedSections.length;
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
    sections: completedSections.map((section) => ({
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
    const runtimeMode = resolveProjectSettings(settings, project.id).settings.defaultRuntimeMode;
    const threadId = newThreadId();
    const createdAt = nowIsoTimestamp();
    const prompt = buildAiMergePrompt({
      assignmentTitle,
      assignmentContext: buildCombinedAssignmentContext(assignmentText, attachments),
      sections: completedSections.map((section) => ({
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
        runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: mergeTitle,
            modelSelection: activeMergeSelection,
            runtimeMode,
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

  const activeStep: TaskSplitStep =
    step === "result" && completedCount === 0 ? (sections.length > 0 ? "sections" : "input") : step;

  const projectSelectValue = selectedProject
    ? `${selectedProject.environmentId}:${selectedProject.id}`
    : SCRATCH_PROJECT_VALUE;

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {activeStep !== "sections"
        ? sections.map((section) =>
            section.threadId ? (
              <TaskSplitSectionObserver
                key={section.id}
                environmentId={activeEnvironmentId}
                sectionId={section.id}
                threadId={section.threadId}
                cachedOutput={section.cachedOutput}
                onProgressSync={handleSectionProgressSync}
              />
            ) : null,
          )
        : null}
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

          <div className="flex items-center gap-1.5">
            <Menu>
              <MenuTrigger
                render={
                  <Button variant="ghost-muted" size="xs" aria-label={gt("More")}>
                    <MoreHorizontalIcon />
                    <T>More</T>
                  </Button>
                }
              />
              <MenuPopup align="end">
                <MenuGroup>
                  <MenuGroupLabel>
                    <T>Target workspace</T>
                  </MenuGroupLabel>
                  {visibleProjects.map((project) => {
                    const key = `${project.environmentId}:${project.id}`;
                    return (
                      <MenuItem key={key} onClick={() => handleSelectWorkspace(key)}>
                        <FolderIcon />
                        <span className="flex-1 truncate">{project.title}</span>
                        {projectSelectValue === key ? <CheckIcon className="size-3.5" /> : null}
                      </MenuItem>
                    );
                  })}
                  <MenuItem onClick={() => handleSelectWorkspace(SCRATCH_PROJECT_VALUE)}>
                    <FolderIcon />
                    <span className="flex-1">
                      <T>Scratch workspace (no project)</T>
                    </span>
                    {projectSelectValue === SCRATCH_PROJECT_VALUE ? (
                      <CheckIcon className="size-3.5" />
                    ) : null}
                  </MenuItem>
                </MenuGroup>
                <MenuSeparator />
                <MenuItem
                  disabled={isSplitting || activeRunCount > 0}
                  onClick={() => {
                    rawFilesByIdRef.current.clear();
                    setSectionStatusById({});
                    resetWorkspace();
                    setStep("input");
                  }}
                >
                  <RotateCcwIcon />
                  <T>New split</T>
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>
        </WorkspacePageHeader>

        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer width="readable" className="gap-6 py-8">
            {/* Compact 3-step switcher */}
            <nav
              aria-label={gt("Task splitter steps")}
              className="mx-auto flex w-fit items-center gap-1 rounded-full border border-border/70 bg-card/50 p-1"
            >
              <button
                type="button"
                onClick={() => setStep("input")}
                className={cn(
                  "rounded-full px-3.5 py-1 text-xs font-medium transition-colors",
                  activeStep === "input"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <T>1. Assignment</T>
              </button>
              <button
                type="button"
                disabled={isSplitting}
                onClick={() => setStep("sections")}
                className={cn(
                  "rounded-full px-3.5 py-1 text-xs font-medium transition-colors disabled:opacity-40",
                  activeStep === "sections"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {sections.length > 0
                  ? gt("2. Sections ({count})", { count: sections.length })
                  : gt("2. Sections")}
              </button>
              <button
                type="button"
                disabled={completedCount === 0}
                onClick={() => setStep("result")}
                className={cn(
                  "rounded-full px-3.5 py-1 text-xs font-medium transition-colors disabled:opacity-40",
                  activeStep === "result"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <T>3. Final answer</T>
              </button>
            </nav>

            {/* Step 1: Assignment Input */}
            {activeStep === "input" ? (
              <section
                className="mx-auto flex w-full max-w-2xl flex-col gap-4 pt-6"
                data-testid="task-split-step-input"
              >
                <h1 className="text-center text-xl font-semibold tracking-tight text-foreground">
                  <T>Split an assignment across models</T>
                </h1>

                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  className={cn(
                    "flex flex-col gap-3 rounded-2xl border bg-card/60 p-4 shadow-xs transition-colors",
                    dragActive ? "border-primary bg-primary/5" : "border-border/80",
                  )}
                >
                  <Textarea
                    rows={7}
                    value={assignmentText}
                    onChange={(event) => setAssignmentText(event.target.value)}
                    placeholder={gt(
                      "Paste the assignment requirements, questions, or rubric here, or drop text, Markdown, PDF, or image files...",
                    )}
                    aria-label={gt("Assignment requirements")}
                  />

                  {attachments.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 px-1">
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
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept=".txt,.md,.markdown,.csv,.json,.pdf,image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={handleFileInputChange}
                      />
                      <Button
                        variant="ghost-muted"
                        size="sm"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <UploadIcon />
                        <T>Upload file</T>
                      </Button>
                    </div>

                    <div className="flex items-center gap-2">
                      {activeSplitterSelection ? (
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
                      ) : null}

                      <Button
                        size="sm"
                        disabled={
                          isSplitting ||
                          (assignmentText.trim().length === 0 && attachments.length === 0)
                        }
                        onClick={() => void handleSplitAssignment()}
                      >
                        {isSplitting ? <Spinner className="size-3.5" /> : <ListTreeIcon />}
                        {isSplitting ? <T>Splitting...</T> : <T>Split into sections</T>}
                      </Button>
                    </div>
                  </div>
                </div>

                {isSplitting ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/40 px-4 py-2.5 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-2">
                      <Spinner className="size-3.5" />
                      <T>Analyzing assignment and splitting into sections...</T>
                    </span>
                    <Button
                      variant="ghost-muted"
                      size="xs"
                      onClick={() => void handleCancelSplit()}
                    >
                      <T>Cancel</T>
                    </Button>
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* Step 2: Sections & Per-Section Model Assignment */}
            {activeStep === "sections" ? (
              <section className="flex flex-col gap-4" data-testid="task-split-step-sections">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-48 flex-1">
                    <Input
                      value={assignmentTitle}
                      onChange={(event) => setAssignmentTitle(event.target.value)}
                      placeholder={gt("Sections")}
                      aria-label={gt("Assignment title")}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost-muted"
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
                    ) : (
                      <Button
                        size="sm"
                        disabled={isRunningAll || sections.length === 0}
                        onClick={() => void handleRunAllSections()}
                      >
                        {isRunningAll ? <Spinner className="size-3.5" /> : <PlayIcon />}
                        {gt(
                          "{count, plural, one {Run {count} section} other {Run {count} sections in parallel}}",
                          { count: sections.length },
                        )}
                      </Button>
                    )}

                    {completedCount > 0 ? (
                      <Button variant="outline" size="sm" onClick={() => setStep("result")}>
                        <T>View answer</T>
                        <ArrowRightIcon />
                      </Button>
                    ) : null}
                  </div>
                </div>

                {activeRunCount > 0 || completedCount > 0 ? (
                  <div className="flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary transition-[width] duration-300"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                      {completedCount} / {sections.length}
                    </span>
                  </div>
                ) : null}

                <div className="flex flex-col gap-2.5">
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
            ) : null}

            {/* Step 3: Merged Final Answer */}
            {activeStep === "result" ? (
              <section className="flex flex-col gap-4" data-testid="task-split-merged-answer">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold tracking-tight text-foreground">
                      <T>Merged final answer</T>
                    </h2>
                    {mergeStale && mergeMode === "ai" ? (
                      <Badge variant="warning" size="sm">
                        <T>Sections updated</T>
                      </Badge>
                    ) : null}
                    {isAiMerging ? <Spinner className="size-3.5" /> : null}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!displayedMergedAnswer}
                      onClick={() => void handleCopyMergedAnswer()}
                    >
                      {copiedAnswer ? <CheckIcon /> : <CopyIcon />}
                      {copiedAnswer ? <T>Copied</T> : <T>Copy</T>}
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!displayedMergedAnswer}
                      onClick={handleDownloadMergedAnswer}
                    >
                      <DownloadIcon />
                      <T>Download .md</T>
                    </Button>

                    <Menu>
                      <MenuTrigger
                        render={
                          <Button variant="ghost-muted" size="sm" aria-label={gt("More")}>
                            <MoreHorizontalIcon />
                            <T>More</T>
                          </Button>
                        }
                      />
                      <MenuPopup align="end">
                        <MenuItem
                          disabled={isAiMerging || !activeMergeSelection}
                          onClick={() => void handleAiMerge()}
                        >
                          <LayersIcon />
                          <T>Polish with model</T>
                        </MenuItem>
                        {activeAiMergedAnswer.length > 0 ? (
                          <MenuItem
                            onClick={() => setMergeMode(mergeMode === "ai" ? "structured" : "ai")}
                          >
                            <CheckIcon />
                            {mergeMode === "ai" ? <T>Show combined</T> : <T>Show AI polished</T>}
                          </MenuItem>
                        ) : null}
                        {mergeThreadId && activeEnvironmentId ? (
                          <MenuItem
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
                          </MenuItem>
                        ) : null}
                        <MenuSeparator />
                        <MenuItem onClick={() => setStep("sections")}>
                          <ListTreeIcon />
                          <T>Back to sections</T>
                        </MenuItem>
                      </MenuPopup>
                    </Menu>
                  </div>
                </div>

                {activeMergeSelection && mergeMode === "ai" ? (
                  <div className="flex items-center justify-end gap-2">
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
                  </div>
                ) : null}

                <div className="rounded-xl border border-border/70 bg-card/45 p-5 text-sm">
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
