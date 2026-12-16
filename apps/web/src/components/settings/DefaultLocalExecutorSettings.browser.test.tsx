import { EnvironmentId, ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import "../../index.css";
import { DefaultLocalExecutorSettings } from "./DefaultLocalExecutorSettings";

const state = vi.hoisted(() => ({ update: vi.fn(), connected: false }));

const executor = {
  environmentId: EnvironmentId.make("executor-peer"),
  providerInstanceId: ProviderInstanceId.make("ollama"),
  model: "qwen",
  attempts: 1,
};

vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: (selector) =>
    selector?.({ ...DEFAULT_UNIFIED_SETTINGS, defaultLocalExecutor: executor }) as never,
  useScopedSettingsMixed: () => false,
  useUpdateScopedSettings: () => state.update,
}));

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    connectedEnvironments: state.connected ? [{ environmentId: executor.environmentId }] : [],
  })) as never,
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentIdentities: () =>
    state.connected ? [{ environmentId: executor.environmentId, label: "Studio Mac" }] : [],
  useEnvironmentProviders: () =>
    new Map([
      [
        executor.environmentId,
        [
          {
            instanceId: executor.providerInstanceId,
            displayName: "Ollama",
            driver: ProviderDriverKind.make("local"),
            enabled: true,
            installed: true,
            status: "ready",
            auth: { status: "authenticated" },
            version: null,
            checkedAt: "2026-01-01T00:00:00.000Z",
            models: [{ slug: "qwen", name: "Qwen", capabilities: null, isCustom: false }],
            slashCommands: [],
            skills: [],
          },
        ],
      ],
    ]),
}));

vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsRow: ({ control }) => <div>{control}</div>,
}));

it("updates attempts for a configured executor absent from the browser's model list", async () => {
  await using screen = await render(<DefaultLocalExecutorSettings />, { router: false });
  const attempts = screen.getByRole("combobox", { name: "Attempts per step" });
  await expect.element(attempts).toBeVisible();
  await attempts.click();
  await page.getByRole("option", { name: "3", exact: true }).click();
  expect(state.update).toHaveBeenCalledWith({
    defaultLocalExecutor: { ...executor, attempts: 3 },
  });
});

it("shows the selected model's display label before the popup is opened", async () => {
  state.connected = true;
  try {
    await using screen = await render(<DefaultLocalExecutorSettings />, { router: false });
    await expect
      .element(screen.getByRole("combobox", { name: "Default local executor" }))
      .toHaveTextContent("Studio Mac · Ollama · Qwen");
  } finally {
    state.connected = false;
  }
});
