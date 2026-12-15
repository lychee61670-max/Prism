import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { GTProvider } from "gt-react";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import zh from "../../i18n/translations/zh.json";

const useThreadRelationshipShells = vi.hoisted(() => vi.fn());
vi.mock("../../state/entities", () => ({ useThreadRelationshipShells }));

import { ContextLimitContinuation } from "./ContextLimitContinuation";

it("offers the automatic continuation above the source composer, not a regular fork", async () => {
  const threadId = ThreadId.make("source");
  const continuation = {
    id: ThreadId.make("continuation"),
    title: "Chat (continued)",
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
});
