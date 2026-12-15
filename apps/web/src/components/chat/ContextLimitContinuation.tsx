import type { ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react";
import { ArrowRightIcon } from "lucide-react";

import { useThreadRelationshipShells } from "../../state/entities";
import { TimelineSystemDivider } from "./TimelineSystemDivider";

export function ContextLimitContinuation(props: {
  readonly threadRef: ScopedThreadRef;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const gt = useGT();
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
  if (!continuation) return null;
  return (
    <TimelineSystemDivider
      icon={ArrowRightIcon}
      label={gt("Open chat", { $context: "verb, opens the automatic continuation chat" })}
      detail={continuation.title}
      actionLabel={gt("Open {title}", { title: continuation.title })}
      onAction={() => props.onOpenThread(continuation.id)}
    />
  );
}
