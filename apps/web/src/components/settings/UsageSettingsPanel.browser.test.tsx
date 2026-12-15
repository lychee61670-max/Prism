import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { UsageSettingsPanel } from "./UsageSettingsPanel";

const environmentId = EnvironmentId.make("usage-test");
const checkedAt = "2026-10-25T16:00:00.000Z";

function provider(
  driver: string,
  usageLimits: NonNullable<ServerProvider["usageLimits"]>,
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: () => ({ environment: { environmentId } }) as never,
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentProviders: () =>
    new Map([
      [
        environmentId,
        [
          provider("codex", {
            checkedAt,
            windows: [
              {
                id: "primary",
                kind: "session",
                label: "5-hour",
                usedPercent: 28,
                windowDurationMins: 300,
              },
              { id: "secondary", kind: "weekly", label: "Weekly", usedPercent: 100 },
            ],
          }),
          provider("deepseek", {
            checkedAt,
            windows: [],
            balances: [{ currency: "CNY", amount: "12.34" }],
          }),
        ],
      ],
    ]),
}));

it("shows meters for remaining quota, but not for account balances", async () => {
  await using screen = await render(<UsageSettingsPanel />);
  const session = screen.getByRole("meter", { name: "5-hour quota" });
  await expect.element(session).toBeVisible();
  await expect.element(session).toHaveAttribute("aria-valuenow", "72");
  await expect.element(session).toHaveAttribute("aria-valuetext", "72% left");
  await expect
    .element(session.getByTestId("quota-arc"))
    .toHaveAttribute("stroke-dasharray", "72 100");
  const weekly = screen.getByRole("meter", { name: "Weekly quota" });
  await expect.element(weekly).toHaveAttribute("aria-valuenow", "0");
  await expect.element(weekly.getByTestId("quota-arc")).not.toBeInTheDocument();
  await expect.element(screen.getByText("CNY 12.34")).toBeVisible();
  await expect
    .element(screen.getByRole("meter", { name: "Account balance" }))
    .not.toBeInTheDocument();
});
