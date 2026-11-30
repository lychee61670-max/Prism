import type { ModelSelection, ThreadId } from "@t3tools/contracts";
import { msg } from "gt-react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { m } from "../../i18n/messages";
import { randomUUID } from "~/lib/utils";
import {
  mergeAdjacentSections,
  type ParsedSplitSection,
  type TaskSplitAttachmentItem,
  type TaskSplitSection,
} from "./taskSplit.logic";

export type TaskSplitMergeMode = "structured" | "ai";
export type TaskSplitStep = "input" | "sections" | "result";

interface TaskSplitStoreState {
  readonly step: TaskSplitStep;
  readonly assignmentTitle: string;
  readonly assignmentText: string;
  readonly attachments: ReadonlyArray<TaskSplitAttachmentItem>;
  readonly targetProjectKey: string | null;
  readonly splitterModelSelection: ModelSelection | null;
  readonly splitThreadId: ThreadId | null;
  readonly splitUsedFallback: boolean;
  readonly sections: ReadonlyArray<TaskSplitSection>;
  readonly mergeMode: TaskSplitMergeMode;
  readonly mergeModelSelection: ModelSelection | null;
  readonly mergeThreadId: ThreadId | null;
  readonly cachedAiMergedAnswer: string;
  readonly mergeStale: boolean;

  readonly setStep: (step: TaskSplitStep) => void;
  readonly setAssignmentTitle: (title: string) => void;
  readonly setAssignmentText: (text: string) => void;
  readonly addAttachments: (items: ReadonlyArray<TaskSplitAttachmentItem>) => void;
  readonly updateAttachment: (
    id: string,
    patch: Partial<Pick<TaskSplitAttachmentItem, "extractedText" | "uploadedAttachment">>,
  ) => void;
  readonly removeAttachment: (id: string) => void;
  readonly setTargetProjectKey: (key: string | null) => void;
  readonly setSplitterModelSelection: (selection: ModelSelection | null) => void;
  readonly setSplitThreadId: (threadId: ThreadId | null) => void;
  readonly applySplitSections: (input: {
    readonly assignmentTitle: string | null;
    readonly sections: ReadonlyArray<
      ParsedSplitSection & { readonly suggestedSelection: ModelSelection | null }
    >;
    readonly usedFallback: boolean;
  }) => void;
  readonly addBlankSection: (defaultSelection: ModelSelection | null) => void;
  readonly updateSection: (
    id: string,
    patch: Partial<
      Pick<
        TaskSplitSection,
        | "title"
        | "description"
        | "prompt"
        | "modelSelection"
        | "threadId"
        | "cachedOutput"
        | "lastRunAt"
      >
    >,
  ) => void;
  readonly deleteSection: (id: string) => void;
  readonly mergeSections: (firstIndex: number, secondIndex: number) => void;
  readonly setMergeMode: (mode: TaskSplitMergeMode) => void;
  readonly setMergeModelSelection: (selection: ModelSelection | null) => void;
  readonly setMergeThreadId: (threadId: ThreadId | null) => void;
  readonly setCachedAiMergedAnswer: (answer: string) => void;
  readonly resetWorkspace: () => void;
}

const INITIAL_DATA = {
  step: "input" as TaskSplitStep,
  assignmentTitle: "",
  assignmentText: "",
  attachments: [] as ReadonlyArray<TaskSplitAttachmentItem>,
  targetProjectKey: null as string | null,
  splitterModelSelection: null as ModelSelection | null,
  splitThreadId: null as ThreadId | null,
  splitUsedFallback: false,
  sections: [] as ReadonlyArray<TaskSplitSection>,
  mergeMode: "structured" as TaskSplitMergeMode,
  mergeModelSelection: null as ModelSelection | null,
  mergeThreadId: null as ThreadId | null,
  cachedAiMergedAnswer: "",
  mergeStale: false,
};

export const useTaskSplitStore = create<TaskSplitStoreState>()(
  persist(
    (set) => ({
      ...INITIAL_DATA,
      setStep: (step) => set({ step }),
      setAssignmentTitle: (assignmentTitle) => set({ assignmentTitle }),
      setAssignmentText: (assignmentText) => set({ assignmentText }),
      addAttachments: (items) =>
        set((state) => ({
          attachments: [...state.attachments, ...items],
        })),
      updateAttachment: (id, patch) =>
        set((state) => ({
          attachments: state.attachments.map((item) =>
            item.id === id ? { ...item, ...patch } : item,
          ),
        })),
      removeAttachment: (id) =>
        set((state) => ({
          attachments: state.attachments.filter((item) => item.id !== id),
        })),
      setTargetProjectKey: (targetProjectKey) => set({ targetProjectKey }),
      setSplitterModelSelection: (splitterModelSelection) => set({ splitterModelSelection }),
      setSplitThreadId: (splitThreadId) => set({ splitThreadId }),
      applySplitSections: ({ assignmentTitle, sections, usedFallback }) =>
        set((state) => ({
          assignmentTitle:
            state.assignmentTitle.trim().length > 0
              ? state.assignmentTitle
              : (assignmentTitle ?? ""),
          splitThreadId: null,
          step: "sections",
          splitUsedFallback: usedFallback,
          mergeThreadId: null,
          cachedAiMergedAnswer: "",
          mergeStale: false,
          sections: sections.map((section) => ({
            id: randomUUID(),
            title: section.title,
            description: section.description,
            prompt: section.prompt,
            recommendedRole: section.recommendedRole,
            suggestedSelection: section.suggestedSelection,
            modelSelection: section.suggestedSelection,
            threadId: null,
            cachedOutput: "",
            lastRunAt: null,
          })),
        })),
      addBlankSection: (defaultSelection) =>
        set((state) => ({
          sections: [
            ...state.sections,
            {
              id: randomUUID(),
              title: m(msg("Section {index}", { index: state.sections.length + 1 })),
              description: "",
              prompt: "",
              recommendedRole: "general",
              suggestedSelection: defaultSelection,
              modelSelection: defaultSelection,
              threadId: null,
              cachedOutput: "",
              lastRunAt: null,
            },
          ],
        })),
      updateSection: (id, patch) =>
        set((state) => ({
          sections: state.sections.map((section) =>
            section.id === id ? { ...section, ...patch } : section,
          ),
          ...(patch.cachedOutput !== undefined && state.cachedAiMergedAnswer.length > 0
            ? { mergeStale: true }
            : {}),
        })),
      deleteSection: (id) =>
        set((state) => ({
          sections: state.sections.filter((section) => section.id !== id),
          ...(state.cachedAiMergedAnswer.length > 0 ? { mergeStale: true } : {}),
        })),
      mergeSections: (firstIndex, secondIndex) =>
        set((state) => ({
          sections: mergeAdjacentSections(state.sections, firstIndex, secondIndex),
          ...(state.cachedAiMergedAnswer.length > 0 ? { mergeStale: true } : {}),
        })),
      setMergeMode: (mergeMode) => set({ mergeMode }),
      setMergeModelSelection: (mergeModelSelection) => set({ mergeModelSelection }),
      setMergeThreadId: (mergeThreadId) => set({ mergeThreadId }),
      setCachedAiMergedAnswer: (cachedAiMergedAnswer) =>
        set({ cachedAiMergedAnswer, mergeStale: false }),
      resetWorkspace: () =>
        set((state) => ({
          ...INITIAL_DATA,
          targetProjectKey: state.targetProjectKey,
          splitterModelSelection: state.splitterModelSelection,
          mergeModelSelection: state.mergeModelSelection,
        })),
    }),
    {
      name: "prism.taskSplit.v1",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        assignmentTitle: state.assignmentTitle,
        assignmentText: state.assignmentText,
        // Drop large image preview data URLs from localStorage; keep metadata and extracted text.
        attachments: state.attachments.map(({ previewUrl: _previewUrl, ...rest }) => rest),
        targetProjectKey: state.targetProjectKey,
        splitterModelSelection: state.splitterModelSelection,
        splitThreadId: state.splitThreadId,
        splitUsedFallback: state.splitUsedFallback,
        sections: state.sections,
        mergeMode: state.mergeMode,
        mergeModelSelection: state.mergeModelSelection,
        mergeThreadId: state.mergeThreadId,
        cachedAiMergedAnswer: state.cachedAiMergedAnswer,
        mergeStale: state.mergeStale,
      }),
    },
  ),
);
