import { createFileRoute } from "@tanstack/react-router";

import { McpSettingsPanel } from "../components/settings/McpSettings";

export const Route = createFileRoute("/_chat/settings/mcp")({
  component: McpSettingsPanel,
});
