import {
  EnvironmentId,
  RunId,
  ThreadId,
  ProviderInstanceId,
  ProviderDriverKind,
} from "@t3tools/contracts";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  groupTaskSessions,
  taskSessionKey,
} from "@t3tools/client-runtime/state/thread-relationships";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { makeThreadFixture } from "../../test-fixtures";
import { SidebarTaskSessions } from "./SidebarTaskSessions";
import type { SidebarProviderEntry } from "./SidebarThreadRow";
import { splitTransferredFiles } from "../chat/workspaceFileDrop";

const environmentId = EnvironmentId.make("task-environment");
const main = makeThreadFixture({ environmentId, id: ThreadId.make("main"), title: "Add export" });
const worker = makeThreadFixture({
  environmentId,
  id: ThreadId.make("worker"),
  title: "Implement export",
  lineage: { parentThreadId: main.id, rootThreadId: main.id, relationshipToParent: "subagent" },
});
const next = makeThreadFixture({
  environmentId,
  id: ThreadId.make("worker-next"),
  title: "Implement export",
  forkedFrom: { type: "run", contextLimit: true, threadId: worker.id, runId: RunId.make("run") },
});
const group = groupTaskSessions([main, worker, next]).byThreadKey.get(taskSessionKey(main))!;

it("keeps task sessions collapsed, then opens the selected worker continuation", async () => {
  const onOpen = vi.fn();
  await using screen = await render(
    <SidebarTaskSessions
      group={group}
      routeThreadKey={taskSessionKey(main)}
      providers={new Map()}
      environmentLabels={new Map()}
      onOpen={onOpen}
    />,
  );
  const toggle = screen.getByRole("button", { name: "Task · 3 sessions" });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect
    .element(screen.getByRole("button", { name: /Delegated session/ }))
    .not.toBeInTheDocument();
  await toggle.click();
  await expect.element(screen.getByRole("button", { name: /Main session/ })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /Delegated session/ })).toBeVisible();
  await screen.getByRole("button", { name: /Context continued · 1/ }).click();
  expect(onOpen).toHaveBeenCalledWith({ environmentId, threadId: next.id });
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
});

it("reveals an open child without making the task impossible to collapse", async () => {
  await using screen = await render(
    <SidebarTaskSessions
      group={group}
      routeThreadKey={scopedThreadKey(scopeThreadRef(environmentId, next.id))}
      providers={new Map()}
      environmentLabels={new Map()}
      onOpen={vi.fn()}
    />,
  );
  const toggle = screen.getByRole("button", { name: "Task · 3 sessions" });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await expect
    .element(screen.getByRole("button", { name: /Context continued · 1/ }))
    .toHaveAttribute("aria-current", "page");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
});

it("keeps local model names visible and preserves custom provider names", async () => {
  const instanceId = ProviderInstanceId.make("local");
  const local = makeThreadFixture({
    ...worker,
    modelSelection: { instanceId, model: "qwen3-coder:30b" },
  });
  const localGroup = groupTaskSessions([main, local]).byThreadKey.get(taskSessionKey(main))!;
  const provider: SidebarProviderEntry = {
    instanceId,
    driverKind: ProviderDriverKind.make("local"),
    enabled: true,
    displayName: "Local Models",
    models: [],
  };
  const props = {
    group: localGroup,
    routeThreadKey: taskSessionKey(local),
    providers: new Map([[environmentId, new Map([[instanceId, provider]])]]),
    environmentLabels: new Map([[environmentId, "Laptop"]]),
    onOpen: vi.fn(),
  };
  await using screen = await render(<SidebarTaskSessions {...props} />);
  await expect.element(screen.getByText("qwen3-coder:30b", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Local models · Laptop", { exact: true })).toBeVisible();
  await screen.rerender(
    <SidebarTaskSessions
      {...props}
      providers={
        new Map([
          [environmentId, new Map([[instanceId, { ...provider, displayName: "My Ollama" }]])],
        ])
      }
    />,
  );
  await expect.element(screen.getByText("My Ollama · Laptop", { exact: true })).toBeVisible();
});

it("claims files for the exact grouped session while keeping the outer drop zone informed", async () => {
  const onFileDropThreads = vi.fn();
  const outerDrop = vi.fn();
  await using screen = await render(
    <div onDrop={outerDrop}>
      <SidebarTaskSessions
        group={group}
        routeThreadKey={taskSessionKey(next)}
        providers={new Map()}
        environmentLabels={new Map()}
        onOpen={vi.fn()}
        onFileDropThreads={onFileDropThreads}
      />
    </div>,
  );
  const file = new File(["fixture"], "task-file.txt", { type: "text/plain" });
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  screen
    .getByRole("button", { name: /Context continued · 1/ })
    .element()
    .dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  expect(onFileDropThreads).toHaveBeenCalledExactlyOnceWith({ environmentId, threadId: next.id }, [
    file,
  ]);
  expect(outerDrop).toHaveBeenCalledOnce();
  expect(outerDrop.mock.calls[0]?.[0].defaultPrevented).toBe(true);
});

it("opens pointer and keyboard action menus for the exact grouped session", async () => {
  const onContextMenu = vi.fn();
  await using screen = await render(
    <SidebarTaskSessions
      group={group}
      routeThreadKey={taskSessionKey(next)}
      providers={new Map()}
      environmentLabels={new Map()}
      onOpen={vi.fn()}
      onContextMenu={onContextMenu}
    />,
  );
  const button = screen.getByRole("button", { name: /Context continued · 1/ }).element();
  button.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: 20,
      clientY: 30,
    }),
  );
  expect(onContextMenu).toHaveBeenCalledExactlyOnceWith(
    { environmentId, threadId: next.id },
    { x: 20, y: 30 },
    "mouse",
  );
  button.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ContextMenu" }));
  expect(onContextMenu).toHaveBeenLastCalledWith(
    { environmentId, threadId: next.id },
    expect.any(Object),
    "keyboard",
  );
});

it("lets the outer sidebar consume folder drops instead of attaching or swallowing them", async () => {
  const onFileDropThreads = vi.fn();
  const onFolders = vi.fn();
  await using screen = await render(
    <div onDrop={(event) => onFolders(splitTransferredFiles(event.dataTransfer).folders)}>
      <SidebarTaskSessions
        group={group}
        routeThreadKey={taskSessionKey(next)}
        providers={new Map()}
        environmentLabels={new Map()}
        onOpen={vi.fn()}
        onFileDropThreads={onFileDropThreads}
      />
    </div>,
  );
  const folder = new File([], "task-fixture-folder");
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      types: ["Files"],
      files: [folder],
      items: [
        {
          kind: "file",
          getAsFile: () => folder,
          webkitGetAsEntry: () => ({ isDirectory: true }),
        },
      ],
    },
  });
  screen
    .getByRole("button", { name: /Context continued · 1/ })
    .element()
    .dispatchEvent(event);
  expect(onFolders).toHaveBeenCalledExactlyOnceWith([folder]);
  expect(onFileDropThreads).not.toHaveBeenCalled();
});
