import { PROVIDER_DISPLAY_NAMES, type ScopedThreadRef } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  groupTaskSessions,
  taskSessionKey,
  taskSessionLabel,
  type TaskSessionGroup,
} from "@t3tools/client-runtime/state/thread-relationships";
import { threadDisplayTitle } from "@t3tools/client-runtime/operations";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useId, useState } from "react";
import { useQuietThreadShells, useServerConfigs } from "../../state/entities";
import { useEnvironmentIdentities, useEnvironmentProviders } from "../../state/environments";
import { deriveProviderEntriesByEnvironment } from "../../providerInstances";
import { buildThreadRouteParams } from "../../threadRoutes";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useRightPanelStore } from "../../rightPanelStore";
import { cn } from "../../lib/utils";
import type { SidebarProviderEntry } from "../sidebar/SidebarThreadRow";
import { getTriggerDisplayModelName } from "./providerIconUtils";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { SessionModelLogo } from "./SessionModelLogo";
import { Button } from "../ui/button";

export function TaskSessionHistory(props: {
  group: TaskSessionGroup<EnvironmentThreadShell>;
  routeThreadKey: string;
  providers: ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>;
  environmentLabels: ReadonlyMap<string, string>;
  onOpen: (ref: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const headingId = useId();
  const [showDetails, setShowDetails] = useState(false);
  return (
    <ThreadDetailsSection
      headingId={headingId}
      title={gt("Task history")}
      separated={false}
      actions={
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={showDetails}
          aria-controls={`${headingId}-sessions`}
          onClick={() => setShowDetails(!showDetails)}
        >
          {gt("Details")}
        </Button>
      }
    >
      <ol
        id={`${headingId}-sessions`}
        className="space-y-0.5"
        data-task-history={taskSessionKey(props.group.root)}
      >
        {props.group.sessions.map((session) => {
          const { thread } = session;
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
          const fullLabel = taskSessionLabel(session, m);
          const label =
            session.kind === "continuation"
              ? gt("Continuation {number}", { number: session.continuation })
              : fullLabel;
          const title = threadDisplayTitle(thread, m);
          const active = taskSessionKey(thread) === props.routeThreadKey;
          return (
            <li
              key={taskSessionKey(thread)}
              style={{ marginInlineStart: Math.min(session.depth, 4) * 8 }}
            >
              <button
                type="button"
                aria-current={active ? "page" : undefined}
                aria-label={[fullLabel, title, modelName].join(" · ")}
                className={cn(
                  "w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
                  active && "bg-muted",
                )}
                onClick={() =>
                  props.onOpen({ environmentId: thread.environmentId, threadId: thread.id })
                }
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <SessionModelLogo model={thread.modelSelection.model} className="size-4" />
                  <span className="min-w-0 flex-1">{label}</span>
                  {active ? (
                    <span className="text-2xs text-muted-foreground">{gt("Current")}</span>
                  ) : isThreadWorking(thread) ? (
                    <span className="text-2xs text-success-foreground">{gt("Working")}</span>
                  ) : null}
                </span>
                {showDetails ? (
                  <>
                    <span className="mt-1 block break-words">{title}</span>
                    <span className="mt-0.5 block break-all text-muted-foreground">
                      {modelName}
                    </span>
                    <span className="block break-words text-muted-foreground">
                      {[providerLabel, props.environmentLabels.get(thread.environmentId)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </>
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>
    </ThreadDetailsSection>
  );
}

export function ThreadTaskHistory(props: { threadRef: ScopedThreadRef }) {
  const threads = useQuietThreadShells();
  const identities = useEnvironmentIdentities();
  const snapshots = useEnvironmentProviders();
  const configs = useServerConfigs();
  const navigate = useNavigate();
  const key = scopedThreadKey(props.threadRef);
  const group = groupTaskSessions(threads).byThreadKey.get(key);
  const providers = deriveProviderEntriesByEnvironment(
    [...configs].map(([id, config]) => [id, snapshots.get(id) ?? [], config.settings] as const),
  );
  if (!group || group.sessions.length < 2) return null;
  return (
    <TaskSessionHistory
      group={group}
      routeThreadKey={key}
      providers={providers}
      environmentLabels={
        new Map(identities.map((identity) => [identity.environmentId, identity.label]))
      }
      onOpen={async (ref) => {
        await navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
        const panel = useRightPanelStore.getState();
        panel.setThreadPanelOpen(ref, "inline", true);
        panel.setThreadPanelOpen(ref, "popover", true);
      }}
    />
  );
}
