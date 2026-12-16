import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { GTProvider } from "gt-react";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import zh from "../../i18n/translations/zh.json";

const useThreadRelationshipShells = vi.hoisted(() => vi.fn());
vi.mock("../../state/entities", () => ({ useThreadRelationshipShells }));

import { ContextLimitContinuation } from "./ContextLimitContinuation";
import { BackgroundThreadContext } from "./backgroundThread";

it("offers the automatic continuation above the source composer, not a regular fork", async () => {
  const threadId = ThreadId.make("source");
  const continuation = {
    id: ThreadId.make("continuation"),
    title: "Chat (continued) (continued)",
    archivedAt: null,
    deletedAt: null,
    createdAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
    forkedFrom: {
      type: "run",
      threadId,
      runId: RunId.make("source-run"),
      contextLimit: true,
    },
  };
  useThreadRelationshipShells.mockReturnValue([
    {
      ...continuation,
      id: ThreadId.make("regular"),
      forkedFrom: { ...continuation.forkedFrom, contextLimit: undefined },
    },
    continuation,
  ]);
  const onOpenThread = vi.fn();
  await using screen = await render(
    <ContextLimitContinuation
      threadRef={{ environmentId: EnvironmentId.make("local"), threadId }}
      onOpenThread={onOpenThread}
    />,
  );
  await screen.getByRole("button", { name: "Open Chat (continued)", exact: true }).click();
  expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(continuation.id);

  await screen.rerender(
    <GTProvider
      locale="zh"
      translations={{
        zh: {
          e027e0afea246717: zh.e027e0afea246717,
          ce591b4de647ecda: zh.ce591b4de647ecda,
          "035771043f30f671": zh["035771043f30f671"],
        },
      }}
    >
      <ContextLimitContinuation
        threadRef={{ environmentId: EnvironmentId.make("local"), threadId }}
        onOpenThread={onOpenThread}
      />
    </GTProvider>,
  );
  await expect.element(screen.getByText("打开对话", { exact: true })).toBeVisible();
  await expect.element(screen.getByText(/Chat（续）$/)).toBeVisible();
});

it("opens a newly arrived continuation only while its source is active", async () => {
  const environmentId = EnvironmentId.make("local");
  const source = ThreadId.make("source");
  const continuation = {
    id: ThreadId.make("continuation"),
    title: "Chat (continued)",
    archivedAt: null,
    deletedAt: null,
    createdAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
    forkedFrom: { type: "run", threadId: source, contextLimit: true },
  };
  const onOpenThread = vi.fn();
  const banner = (threadId: ThreadId, autoOpen = true) => (
    <ContextLimitContinuation
      threadRef={{ environmentId, threadId }}
      autoOpen={autoOpen}
      onOpenThread={onOpenThread}
    />
  );
  useThreadRelationshipShells.mockReturnValue([]);
  await using screen = await render(banner(source));
  useThreadRelationshipShells.mockReturnValue([continuation]);
  await screen.rerender(banner(ThreadId.make("other")));
  expect(onOpenThread).not.toHaveBeenCalled();
  await screen.rerender(banner(source));
  await expect.element(screen.getByRole("button")).toBeVisible();
  expect(onOpenThread).not.toHaveBeenCalled();

  const next = {
    ...continuation,
    id: ThreadId.make("new-continuation"),
    createdAt: DateTime.makeUnsafe("2026-01-01T00:01:00Z"),
  };
  useThreadRelationshipShells.mockReturnValue([continuation, next]);
  await screen.rerender(banner(source));
  expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(next.id);
  await screen.rerender(banner(source));
  expect(onOpenThread).toHaveBeenCalledTimes(1);
});

it("keeps Settings or Usage open if the background chat rolls over", async () => {
  const threadRef = {
    environmentId: EnvironmentId.make("local"),
    threadId: ThreadId.make("source"),
  };
  const continuation = {
    id: ThreadId.make("continuation"),
    title: "Chat (continued)",
    archivedAt: null,
    deletedAt: null,
    createdAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
    forkedFrom: { type: "run", threadId: threadRef.threadId, contextLimit: true },
  };
  const onOpenThread = vi.fn();
  const chat = (background: boolean) => (
    <BackgroundThreadContext value={background}>
      <ContextLimitContinuation threadRef={threadRef} autoOpen onOpenThread={onOpenThread} />
    </BackgroundThreadContext>
  );

  useThreadRelationshipShells.mockReturnValue([]);
  await using screen = await render(chat(false));
  await screen.rerender(chat(true));
  useThreadRelationshipShells.mockReturnValue([continuation]);
  await screen.rerender(chat(true));
  expect(onOpenThread).not.toHaveBeenCalled();

  await screen.rerender(chat(false));
  expect(onOpenThread).not.toHaveBeenCalled();
  await screen.getByRole("button").click();
  expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(continuation.id);
});
