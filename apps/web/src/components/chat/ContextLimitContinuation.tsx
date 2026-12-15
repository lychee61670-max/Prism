import type { ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { threadDisplayTitle } from "@t3tools/client-runtime/operations";
import * as DateTime from "effect/DateTime";
import { useGT, useMessages } from "gt-react";
import { ArrowRightIcon } from "lucide-react";
import { use, useEffect, useEffectEvent, useRef } from "react";

import { useThreadRelationshipShells } from "../../state/entities";
import { BackgroundThreadContext } from "./backgroundThread";
import { TimelineSystemDivider } from "./TimelineSystemDivider";

export function ContextLimitContinuation(props: {
  readonly threadRef: ScopedThreadRef;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly autoOpen?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const backgroundThread = use(BackgroundThreadContext);
  const autoOpen = props.autoOpen && !backgroundThread;
  const shells = useThreadRelationshipShells(props.threadRef);
  const continuation = shells
    .filter(
      (shell) =>
        shell.forkedFrom?.type === "run" &&
        shell.forkedFrom.contextLimit === true &&
        shell.forkedFrom.threadId === props.threadRef.threadId &&
        shell.archivedAt === null &&
        shell.deletedAt === null,
    )
    .toSorted(
      (a, b) => DateTime.toEpochMillis(b.createdAt) - DateTime.toEpochMillis(a.createdAt),
    )[0];
  const { environmentId, threadId } = props.threadRef;
  const continuationId = continuation?.id;
  const continuationCreatedAt = continuation && DateTime.toEpochMillis(continuation.createdAt);
  const latest = useRef<{
    environmentId: ScopedThreadRef["environmentId"];
    threadId: ThreadId;
    createdAt: number | undefined;
  }>(undefined);
  const openContinuation = useEffectEvent((id: ThreadId) => props.onOpenThread(id));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs the active route when its continuation arrives
  useEffect(() => {
    const previous = latest.current;
    if (!autoOpen) {
      latest.current = undefined;
    } else if (previous?.environmentId !== environmentId || previous.threadId !== threadId) {
      latest.current = { environmentId, threadId, createdAt: continuationCreatedAt };
    } else if (
      continuationId !== undefined &&
      continuationCreatedAt !== undefined &&
      (previous.createdAt === undefined || continuationCreatedAt > previous.createdAt)
    ) {
      latest.current = { environmentId, threadId, createdAt: continuationCreatedAt };
      openContinuation(continuationId);
    }
  }, [autoOpen, continuationCreatedAt, continuationId, environmentId, threadId]);
  if (!continuation) return null;
  const title = threadDisplayTitle(continuation, m);
  return (
    <TimelineSystemDivider
      icon={ArrowRightIcon}
      label={gt("Open chat", { $context: "verb, opens the automatic continuation chat" })}
      detail={title}
      actionLabel={gt("Open {title}", { title })}
      onAction={() => props.onOpenThread(continuation.id)}
    />
  );
}
