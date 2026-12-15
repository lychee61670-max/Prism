import { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import "../../index.css";
import { DefaultLocalExecutorSettings } from "./DefaultLocalExecutorSettings";

const state = vi.hoisted(() => ({ update: vi.fn() }));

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
  useSettingsScope: (() => ({ connectedEnvironments: [] })) as never,
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentIdentities: () => [],
  useEnvironmentProviders: () => new Map(),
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
  await screen.getByRole("option", { name: "3", exact: true }).click();
  expect(state.update).toHaveBeenCalledWith({
    defaultLocalExecutor: { ...executor, attempts: 3 },
  });
});
