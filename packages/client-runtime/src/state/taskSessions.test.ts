import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts";
import { groupTaskSessions, taskSessionKey } from "./taskSessions.ts";
import { scopedThreadKey } from "../environment/scoped.ts";

type TaskThread = Parameters<typeof groupTaskSessions>[0][number];
const env = EnvironmentId.make("online");
const peer = EnvironmentId.make("local-machine");
function thread(id: string, overrides: Partial<TaskThread> = {}): TaskThread {
  return {
    id: ThreadId.make(id),
    environmentId: env,
    lineage: { rootThreadId: ThreadId.make(id), parentThreadId: null, relationshipToParent: null },
    archivedAt: null,
    createdAt: "2026-12-15T00:00:00.000Z",
    ...overrides,
  };
}
function continued(id: string, parent: TaskThread): TaskThread {
  return thread(id, {
    environmentId: parent.environmentId,
    createdAt: "2026-12-15T01:00:00.000Z",
    lineage: { ...parent.lineage, parentThreadId: parent.id, relationshipToParent: "fork" },
    forkedFrom: { type: "run", contextLimit: true, threadId: parent.id, runId: RunId.make("run") },
  });
}
const groupFor = (threads: readonly TaskThread[], selected: TaskThread) =>
  groupTaskSessions(threads).byThreadKey.get(taskSessionKey(selected))!;

describe("task session groups", () => {
  it("uses the public route/list key format, not the internal entity-cache key", () => {
    const main = thread("main");
    expect(taskSessionKey(main)).toBe(
      scopedThreadKey({ environmentId: main.environmentId, threadId: main.id }),
    );
    expect(groupTaskSessions([main]).byThreadKey.get("online:main")?.root).toBe(main);
  });
  it("keeps multi-hop worker continuations and parallel attempts under their main task", () => {
    const main = thread("main");
    const worker = thread("worker", {
      lineage: { rootThreadId: main.id, parentThreadId: main.id, relationshipToParent: "subagent" },
    });
    const next = continued("worker-next", worker);
    const last = continued("worker-last", next);
    const otherAttempt = thread("worker-2", { lineage: worker.lineage });
    const mainNext = continued("main-next", main);
    const group = groupFor([last, mainNext, otherAttempt, main, next, worker], last);
    expect(group.root).toBe(main);
    expect(group.representative).toBe(mainNext);
    expect(group.sessions.map(({ thread: item }) => item.id)).toEqual([
      main.id,
      otherAttempt.id,
      worker.id,
      next.id,
      last.id,
      mainNext.id,
    ]);
    expect(group.sessions.find(({ thread: item }) => item === last)).toMatchObject({
      kind: "continuation",
      continuation: 2,
      delegated: true,
    });
  });

  it("uses environment-scoped identities for remote delegation and its successors", () => {
    const main = thread("same-id");
    const worker = thread("same-id", {
      environmentId: peer,
      delegatedFrom: { environmentId: env, threadId: main.id, title: "Task" },
    });
    const next = continued("next", worker);
    const group = groupFor([main, worker, next], next);
    expect(group.root).toBe(main);
    expect(group.representative).toBe(main);
    expect(group.sessions).toHaveLength(3);
    expect(group.sessions[2]).toMatchObject({ continuation: 1, delegated: true });
  });

  it("never groups a manual fork just because it shares a lineage root or title", () => {
    const main = thread("main");
    const fork = thread("manual", {
      lineage: { rootThreadId: main.id, parentThreadId: main.id, relationshipToParent: "fork" },
      forkedFrom: { type: "run", threadId: main.id, runId: RunId.make("run") },
    });
    const next = continued("manual-next", fork);
    const groups = groupTaskSessions([main, fork, next]);
    expect(groups.groups.size).toBe(2);
    expect(groups.byThreadKey.get(taskSessionKey(next))?.root).toBe(fork);
  });

  it.each(["archived", "unavailable"])(
    "keeps remote continuations with their delegator when the worker is %s",
    (state) => {
      const main = thread("main");
      const delegatedFrom = { environmentId: env, threadId: main.id, title: "Task" };
      const worker = thread("worker", { environmentId: peer, delegatedFrom });
      const next = { ...continued("next", worker), delegatedFrom };
      const threads = [main, next];
      if (state === "archived") threads.push({ ...worker, archivedAt: "2026-12-15T02:00:00.000Z" });
      const group = groupFor(threads, next);
      expect(group.root).toBe(main);
      expect(group.sessions.map(({ thread: session }) => session.id)).toEqual([main.id, next.id]);
      expect(group.sessions[1]?.delegated).toBe(true);
    },
  );

  it("keeps orphaned continuations visible when their parent is unavailable or archived", () => {
    const main = thread("main", { archivedAt: "2026-12-15T02:00:00.000Z" });
    const next = continued("next", main);
    expect(groupFor([next], next).representative).toBe(next);
    expect(groupFor([main, next], next).root).toBe(next);
  });

  it("keeps cyclic links independent and terminates", () => {
    const a = continued("a", thread("b"));
    const b = continued("b", a);
    const groups = groupTaskSessions([a, b]);
    expect(groups.groups.size).toBe(2);
    expect(groupFor([a, b], a).representative).toBe(a);
  });

  it("preserves a pinned or active main session instead of parking its task", () => {
    const main = thread("main", { pinnedAt: "2026-12-15T00:00:00.000Z" });
    const next = continued("next", main);
    expect(groupFor([main, next], main).representative).toBe(main);
    const active = { ...main, pinnedAt: null };
    const settled = { ...next, settledOverride: "settled" as const };
    expect(groupFor([active, settled], active).representative).toBe(active);
  });
});
