import type { ContextMenuSource, ScopedThreadRef } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  taskSessionKey,
  type TaskSessionGroup,
} from "@t3tools/client-runtime/state/thread-relationships";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useId, useState } from "react";
import { useGT } from "gt-react";

import { cn } from "../../lib/utils";
import type { SidebarProviderEntry } from "./SidebarThreadRow";
import { makeWorkspaceFileDropHandlers } from "../chat/workspaceFileDrop";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "../../contextMenuSource";
import { SessionModelLogo, sessionModelBrand } from "../chat/SessionModelLogo";

export function SidebarTaskSessions(props: {
  group: TaskSessionGroup<EnvironmentThreadShell>;
  routeThreadKey: string | null;
  providers: ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>;
  onOpen: (ref: ScopedThreadRef) => void;
  onShowDetails: (ref: ScopedThreadRef) => void;
  onFileDropThreads?: (ref: ScopedThreadRef, files: File[]) => void;
  onContextMenu?: (
    ref: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const panelId = useId();
  const [open, setOpen] = useState<boolean | null>(null);
  const { group } = props;
  // Keep the user's expansion across the brief family-row gap when changing task segments.
  if (group.sessions.length < 2) return null;
  const selected = group.sessions.find(
    ({ thread }) => taskSessionKey(thread) === props.routeThreadKey,
  );
  const expanded = open ?? (selected !== undefined && selected.thread !== group.representative);
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
  const lanes = [
    { delegated: false, sessions: group.sessions.filter((session) => !session.delegated) },
    { delegated: true, sessions: group.sessions.filter((session) => session.delegated) },
  ].filter((lane) => lane.sessions.length > 0);
  const providerFor = (thread: EnvironmentThreadShell) =>
    props.providers
      .get(thread.environmentId)
      ?.get(thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId);
  return (
    <div className="mx-1 mb-1" data-task-sessions={taskSessionKey(group.root)}>
      <button
        type="button"
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover focus-visible:outline-2 focus-visible:outline-ring"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setOpen(!expanded)}
      >
        <Chevron aria-hidden className="size-3 shrink-0" />
        <span>{gt("Task")}</span>
      </button>
      {expanded ? (
        <ul id={panelId} className="ml-3 border-l border-sidebar-border pl-1">
          {lanes.map((lane) => {
            const active = selected !== undefined && selected.delegated === lane.delegated;
            const session =
              (active ? selected : undefined) ??
              lane.sessions.reduce((latest, candidate) =>
                candidate.thread.createdAt >= latest.thread.createdAt ? candidate : latest,
              );
            const { thread } = session;
            const ref = { environmentId: thread.environmentId, threadId: thread.id };
            const provider = providerFor(thread);
            const label = provider
              ? provider.driverKind === "local"
                ? gt("Local-{model}", {
                    model:
                      sessionModelBrand(thread.modelSelection.model) ?? thread.modelSelection.model,
                  })
                : gt("Cloud-{model}", { model: provider.displayName })
              : lane.delegated
                ? gt("Delegated execution")
                : gt("Main session");
            const fileDropHandlers = makeWorkspaceFileDropHandlers({
              setDragActive: () => {},
              addFiles: (files) => props.onFileDropThreads?.(ref, files),
              addFolders: () => {},
            });
            return (
              <li key={String(lane.delegated)} className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  {...fileDropHandlers}
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-sidebar-row-hover focus-visible:outline-2 focus-visible:outline-ring",
                    active
                      ? "bg-sidebar-row-active text-sidebar-foreground"
                      : "text-sidebar-muted-foreground",
                  )}
                  onClick={() => props.onOpen(ref)}
                  onKeyDown={openContextMenuFromKeyboard}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    props.onContextMenu?.(
                      ref,
                      { x: event.clientX, y: event.clientY },
                      contextMenuSourceOf(event),
                    );
                  }}
                >
                  <SessionModelLogo model={thread.modelSelection.model} className="size-4" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {lane.sessions.some(
                    ({ thread: member }) =>
                      member.hasPendingApprovals || member.hasPendingUserInput,
                  ) ? (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-warning-foreground"
                      aria-label={gt("Needs attention")}
                    />
                  ) : lane.sessions.some(({ thread: member }) => isThreadWorking(member)) ? (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-success-foreground"
                      aria-label={gt("Working")}
                    />
                  ) : null}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(true);
                    props.onShowDetails(ref);
                  }}
                  aria-label={gt("View {count} segments", { count: lane.sessions.length })}
                  className="shrink-0 rounded px-1.5 py-1 text-2xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {gt("{count} segments", { count: lane.sessions.length })}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
