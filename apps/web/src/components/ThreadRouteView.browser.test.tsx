import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EMPTY_ENVIRONMENT_THREAD_STATE } from "@t3tools/client-runtime/state/threads";
import { EnvironmentId, ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import type { ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";

const calls = vi.hoisted(() => {
  const release = vi.fn();
  return {
    release,
    mountHistory: vi.fn(() => release),
    unlistedDetail: vi.fn(),
    navigate: vi.fn(),
  };
});

const parent = scopeThreadRef(EnvironmentId.make("listed-environment"), ThreadId.make("parent"));

vi.mock(import("./ChatView"), () => ({
  default: () => <div>Listed parent is open</div>,
}));
vi.mock(import("./ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => calls.navigate) as never,
}));
vi.mock(import("../state/shell"), async (original) => ({
  ...(await original()),
  useEnvironmentShellStatus: () => "live" as const,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useEnvironmentThreadRefs: (() => [parent]) as never,
  useAnyEnvironmentHiding: () => false,
  useQuietThreadShell: ((ref: ScopedThreadRef | null) =>
    ref?.threadId === parent.threadId
      ? { environmentId: parent.environmentId, id: parent.threadId, deletedAt: null }
      : null) as never,
}));
vi.mock(import("../state/threads"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  return {
    ...actual,
    useEnvironmentThread: calls.unlistedDetail,
    environmentThreadShells: {
      ...actual.environmentThreadShells,
      hiddenThreadKeysAtom: Atom.make(new Set<string>()),
    },
    environmentThreadDetails: {
      ...actual.environmentThreadDetails,
      quietThreadAtom: (() => Atom.make(null)) as never,
    },
    threadFamilies: { ...actual.threadFamilies, mountHistory: calls.mountHistory },
  };
});

import { render } from "../../test/render";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { ThreadRouteView } from "./ThreadRouteView";

it("loads native history for an already-listed parent and releases it when its route closes", async () => {
  calls.mountHistory.mockClear();
  calls.release.mockClear();
  calls.unlistedDetail.mockReturnValue(EMPTY_ENVIRONMENT_THREAD_STATE);
  {
    await using screen = await render(
      <ThreadRouteView target={{ kind: "server", threadRef: parent }} />,
    );
    await expect.element(screen.getByText("Listed parent is open")).toBeVisible();
    expect(calls.unlistedDetail).toHaveBeenCalledWith(null, null);
    expect(calls.mountHistory).toHaveBeenCalledWith(
      appAtomRegistry,
      parent.environmentId,
      parent.threadId,
      expect.anything(),
    );
  }
  expect(calls.release).toHaveBeenCalled();
});
