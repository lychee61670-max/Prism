import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { McpSettingsPanel } from "./McpSettings";

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: () =>
    ({
      scope: { kind: "environment" },
      environment: {
        environmentId: EnvironmentId.make("mcp-test"),
        connection: { phase: "connected" },
        serverConfig: {
          mcpServerSettings: true,
          environment: { platform: { os: "linux" } },
        },
      },
    }) as never,
}));

it("includes Local Models among the sessions that can use MCP servers", async () => {
  await using screen = await render(<McpSettingsPanel />);
  await expect.element(screen.getByText("No MCP servers configured.")).toBeVisible();
  await expect
    .element(screen.getByText(/Codex, Antigravity, and Local Models sessions/))
    .toBeVisible();
});
