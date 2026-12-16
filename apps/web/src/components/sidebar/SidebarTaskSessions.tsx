import type { ContextMenuSource, ScopedThreadRef } from "@t3tools/contracts";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  taskSessionKey,
  taskSessionLabel,
  type TaskSessionGroup,
} from "@t3tools/client-runtime/state/thread-relationships";
import { threadDisplayTitle } from "@t3tools/client-runtime/operations";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { ArrowRightIcon, ChevronDownIcon, ChevronRightIcon, NetworkIcon } from "lucide-react";
import { useId, useState } from "react";
import { useGT, useMessages } from "gt-react";

import { cn } from "../../lib/utils";
import type { SidebarProviderEntry } from "./SidebarThreadRow";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { makeWorkspaceFileDropHandlers } from "../chat/workspaceFileDrop";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "../../contextMenuSource";

export function SidebarTaskSessions(props: {
  group: TaskSessionGroup<EnvironmentThreadShell>;
  routeThreadKey: string | null;
  providers: ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>;
  environmentLabels: ReadonlyMap<string, string>;
  onOpen: (ref: ScopedThreadRef) => void;
  onFileDropThreads?: (ref: ScopedThreadRef, files: File[]) => void;
  onContextMenu?: (
    ref: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const panelId = useId();
  const [open, setOpen] = useState<boolean | null>(null);
  const { group } = props;
  const selectedChild = group.sessions.some(
    ({ thread }) =>
      taskSessionKey(thread) === props.routeThreadKey && thread !== group.representative,
  );
  const expanded = open ?? selectedChild;
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
  return (
    <div className="mx-1 mb-1" data-task-sessions={taskSessionKey(group.root)}>
      <button
        type="button"
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-ring"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setOpen(!expanded)}
      >
        <Chevron aria-hidden className="size-3 shrink-0" />
        <NetworkIcon aria-hidden className="size-3 shrink-0" />
        <span className="flex-1">
          {gt("Task · {count} sessions", { count: group.sessions.length })}
        </span>
        {group.sessions.some(
          ({ thread }) => thread.hasPendingApprovals || thread.hasPendingUserInput,
        ) ? (
          <span className="text-warning-foreground">{gt("Needs attention")}</span>
        ) : group.sessions.some(({ thread }) => isThreadWorking(thread)) ? (
          <span className="text-success-foreground">{gt("Working")}</span>
        ) : null}
      </button>
      {expanded ? (
        <ul id={panelId} className="ml-3 border-l border-sidebar-border pl-1">
          {group.sessions.map((session) => {
            const { thread } = session;
            const key = taskSessionKey(thread);
            const provider = props.providers
              .get(thread.environmentId)
              ?.get(thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId);
            const providerLabel =
              provider?.driverKind === "local" &&
              provider.displayName === PROVIDER_DISPLAY_NAMES[provider.driverKind]
                ? gt("Local models")
                : provider?.displayName;
            const model = provider?.models.find(
              (entry) => entry.slug === thread.modelSelection.model,
            );
            const modelName = model
              ? getTriggerDisplayModelName(model, provider?.driverKind)
              : thread.modelSelection.model;
            const label = taskSessionLabel(session, m);
            const title = threadDisplayTitle(thread, m);
            const location = [providerLabel, props.environmentLabels.get(thread.environmentId)]
              .filter(Boolean)
              .join(" · ");
            const active = key === props.routeThreadKey;
            const fileDropHandlers = makeWorkspaceFileDropHandlers({
              setDragActive: () => {},
              addFiles: (files) =>
                props.onFileDropThreads?.(
                  { environmentId: thread.environmentId, threadId: thread.id },
                  files,
                ),
              addFolders: () => {},
            });
            return (
              <li
                key={key}
                className={cn(session.delegated && "ml-2")}
                {...fileDropHandlers}
                onDrop={(event) => {
                  event.stopPropagation();
                  fileDropHandlers.onDrop(event);
                }}
              >
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-current={active ? "page" : undefined}
                        aria-label={[label, title, modelName].join(" · ")}
                        className={cn(
                          "my-0.5 flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-sidebar-row-hover focus-visible:outline-2 focus-visible:outline-ring",
                          active
                            ? "bg-sidebar-row-active text-sidebar-foreground"
                            : "text-sidebar-foreground",
                        )}
                        onClick={() =>
                          props.onOpen({ environmentId: thread.environmentId, threadId: thread.id })
                        }
                        onKeyDown={openContextMenuFromKeyboard}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          props.onContextMenu?.(
                            { environmentId: thread.environmentId, threadId: thread.id },
                            { x: event.clientX, y: event.clientY },
                            contextMenuSourceOf(event),
                          );
                        }}
                      />
                    }
                  >
                    <span className="flex w-full items-center gap-1.5">
                      {session.kind === "continuation" ? (
                        <ArrowRightIcon aria-hidden className="size-3 shrink-0" />
                      ) : null}
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      {isThreadWorking(thread) ? (
                        <span className="text-success-foreground">{gt("Working")}</span>
                      ) : null}
                      {active ? (
                        <span className="shrink-0 text-muted-foreground">{gt("Current")}</span>
                      ) : null}
                    </span>
                    {session.kind === "delegation" ? (
                      <span className="w-full truncate">{title}</span>
                    ) : null}
                    <span className="w-full break-all text-sidebar-muted-foreground">
                      {modelName}
                    </span>
                    <span className="w-full break-words text-sidebar-muted-foreground">
                      {location}
                    </span>
                  </TooltipTrigger>
                  <TooltipPopup side="right">
                    <div>{title}</div>
                    <div>{modelName}</div>
                    <div>{location}</div>
                  </TooltipPopup>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
