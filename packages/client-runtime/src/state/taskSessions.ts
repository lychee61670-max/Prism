import type { EnvironmentThreadShell } from "./models.ts";
import { scopedThreadKey as threadKey } from "../environment/scoped.ts";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

type TaskThread = Pick<EnvironmentThreadShell, "environmentId" | "id" | "lineage"> &
  Partial<
    Pick<
      EnvironmentThreadShell,
      | "forkedFrom"
      | "delegatedFrom"
      | "createdAt"
      | "archivedAt"
      | "deletedAt"
      | "pinnedAt"
      | "settledOverride"
      | "snoozedUntil"
    >
  >;

export interface TaskSession<T extends TaskThread> {
  readonly thread: T;
  readonly kind: "main" | "delegation" | "continuation";
  readonly depth: number;
  readonly continuation: number;
  readonly delegated: boolean;
}

export interface TaskSessionGroup<T extends TaskThread> {
  readonly root: T;
  /** The latest main conversation, unless an earlier one is pinned or still active. */
  readonly representative: T;
  readonly sessions: readonly TaskSession<T>[];
}

export function taskSessionLabel(
  session: Pick<TaskSession<TaskThread>, "kind" | "continuation">,
  resolve: MFunctionType = mFallback,
): string {
  return session.kind === "continuation"
    ? resolve(msg("Context continued · {number}", { number: session.continuation }))
    : session.kind === "delegation"
      ? resolve(msg("Delegated session"))
      : resolve(msg("Main session"));
}

export const taskSessionKey = (thread: Pick<TaskThread, "environmentId" | "id">) =>
  threadKey({ environmentId: thread.environmentId, threadId: thread.id });

/** Only explicit task links count. In particular, a manual fork starts its own task. */
export function groupTaskSessions<T extends TaskThread>(threads: readonly T[]) {
  const byKey = new Map(
    threads
      .filter((thread) => thread.archivedAt == null && thread.deletedAt == null)
      .map((thread) => [taskSessionKey(thread), thread]),
  );
  const parents = new Map<string, { key: string; kind: "delegation" | "continuation" }>();
  for (const [key, thread] of byKey) {
    if (thread.lineage.sideChat || thread.lineage.workflowStep) continue;
    const source = thread.forkedFrom;
    const predecessor =
      source?.type === "run" && source.contextLimit === true
        ? threadKey({ environmentId: thread.environmentId, threadId: source.threadId })
        : null;
    const parent =
      predecessor !== null && byKey.has(predecessor)
        ? {
            key: predecessor,
            kind: "continuation" as const,
          }
        : thread.delegatedFrom != null
          ? { key: threadKey(thread.delegatedFrom), kind: "delegation" as const }
          : thread.lineage.relationshipToParent === "subagent" &&
              thread.lineage.parentThreadId !== null
            ? {
                key: threadKey({
                  environmentId: thread.environmentId,
                  threadId: thread.lineage.parentThreadId,
                }),
                kind: "delegation" as const,
              }
            : null;
    // Missing/archived parents must not swallow an otherwise visible continuation.
    if (parent !== null && parent.key !== key && byKey.has(parent.key)) parents.set(key, parent);
  }

  const roots = new Map<string, string>();
  for (const key of byKey.keys()) {
    if (roots.has(key)) continue;
    const path = new Set<string>();
    let current = key;
    while (!roots.has(current) && !path.has(current)) {
      path.add(current);
      const parent = parents.get(current);
      if (parent === undefined) break;
      current = parent.key;
    }
    if (path.has(current) && parents.has(current) && !roots.has(current)) {
      // Corrupt cycles stay independent, not hidden behind an arbitrary member.
      for (const item of path) roots.set(item, item);
    } else {
      const root = roots.get(current) ?? current;
      for (const item of path) roots.set(item, root);
    }
  }

  const children = new Map<string, string[]>();
  for (const [key, parent] of parents) {
    if (roots.get(key) !== roots.get(parent.key) || roots.get(key) === key) continue;
    const siblings = children.get(parent.key) ?? [];
    siblings.push(key);
    children.set(parent.key, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) =>
      (byKey.get(a)?.createdAt ?? "").localeCompare(byKey.get(b)?.createdAt ?? ""),
    );
  }

  const groups = new Map<string, TaskSessionGroup<T>>();
  const byThreadKey = new Map<string, TaskSessionGroup<T>>();
  for (const [key, root] of byKey) {
    if (roots.get(key) !== key) continue;
    const sessions: TaskSession<T>[] = [];
    const pending: TaskSession<T>[] = [
      { thread: root, kind: "main", depth: 0, continuation: 0, delegated: false },
    ];
    while (pending.length > 0) {
      const session = pending.pop()!;
      sessions.push(session);
      const descendants = children.get(taskSessionKey(session.thread)) ?? [];
      for (let i = descendants.length - 1; i >= 0; i--) {
        const childKey = descendants[i]!;
        const kind = parents.get(childKey)!.kind;
        pending.push({
          thread: byKey.get(childKey)!,
          kind,
          depth: session.depth + 1,
          continuation: kind === "continuation" ? session.continuation + 1 : 0,
          delegated: session.delegated || kind === "delegation",
        });
      }
    }
    const priority = (thread: T) =>
      (thread.pinnedAt != null ? 4 : 0) +
      (thread.settledOverride !== "settled" ? 2 : 0) +
      (thread.snoozedUntil == null ? 1 : 0);
    const representative = sessions
      .filter((session) => !session.delegated)
      .map((session) => session.thread)
      .sort(
        (a, b) => priority(b) - priority(a) || (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
      )[0]!;
    const group = { root, representative, sessions };
    groups.set(key, group);
    for (const session of sessions) byThreadKey.set(taskSessionKey(session.thread), group);
  }
  return { groups, byThreadKey };
}
