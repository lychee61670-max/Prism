import { MonitorIcon } from "lucide-react";
import { useGT } from "gt-react";

import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { useEnvironments, type EnvironmentPresentation } from "../../state/environments";
import { useEnvironmentSessionState } from "../../state/session";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import {
  classifyProviderEnvironmentAccess,
  resolveRemoteOperateAccess,
} from "../settings/ProviderSettingsPanel.logic";
import { SettingsRow, SettingsSection } from "../settings/settingsLayout";
import { supportsComputerUse } from "../settings/settingsSearch";
import { Badge } from "../ui/badge";
import { ScrollArea } from "../ui/scroll-area";
import { Switch } from "../ui/switch";
import { WorkspacePageContainer } from "../WorkspacePageContainer";

export function ComputerUsePage() {
  const gt = useGT();
  const { environments } = useEnvironments();
  const hosts = environments.filter(supportsComputerUse);

  return (
    <AppRouteModal label={gt("Computer Use")}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-12 shrink-0 items-center gap-1 border-b ps-5 pe-2">
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {gt("Computer Use")}
          </h1>
          <AppRouteModalClose />
        </header>
        <ScrollArea className="min-h-0 flex-1" observeContent>
          <WorkspacePageContainer>
            <p className="text-sm text-muted-foreground">
              {gt(
                "Let agents see and control this computer: take screenshots, move the mouse, type, open apps, and wait for the screen to update.",
              )}
            </p>
            {hosts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {gt("Connect a Mac or Windows environment to use Computer Use.")}
              </p>
            ) : (
              <SettingsSection title={gt("Computer Use")} hideTitle>
                {hosts.map((environment) => (
                  <ComputerUseHostRow key={environment.environmentId} environment={environment} />
                ))}
              </SettingsSection>
            )}
          </WorkspacePageContainer>
        </ScrollArea>
      </div>
    </AppRouteModal>
  );
}

function ComputerUseHostRow({ environment }: { readonly environment: EnvironmentPresentation }) {
  const gt = useGT();
  const { environmentId } = environment;
  const sessionState = useEnvironmentSessionState(environmentId);
  const access = classifyProviderEnvironmentAccess({
    connectionPhase: environment.connection.phase,
    hasServerConfig: environment.serverConfig !== null,
    operateAccess: resolveRemoteOperateAccess({
      session: sessionState.data,
      isPending: sessionState.isPending,
      hasError: sessionState.hasError,
    }),
  });
  const enabled = useEnvironmentSettings(environmentId, (settings) => settings.computerUseEnabled);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const windows = environment.serverConfig?.environment.platform.os === "windows";

  return (
    <SettingsRow
      title={
        <span className="inline-flex items-center gap-2">
          <MonitorIcon className="size-3.5 text-muted-foreground" aria-hidden />
          <span>{environment.label}</span>
          <Badge variant="outline" size="sm">
            {windows ? "Windows" : "macOS"}
          </Badge>
        </span>
      }
      description={
        <>
          {windows
            ? gt(
                "Expose built-in Windows screenshot, mouse, keyboard, and app-control MCP tools to agent sessions (works with Codex and local vision models). Relay must run in an unlocked desktop session; run it as administrator to control elevated apps.",
              )
            : gt(
                "Expose built-in macOS screenshot, mouse, keyboard, and app-control MCP tools to agent sessions (works with Codex and local vision models). Requires Screen Recording and Accessibility permissions in System Settings.",
              )}{" "}
          {gt("Tools: screenshot, mouse, keyboard, screen info, open apps and links, wait.")}
        </>
      }
      control={
        <Switch
          size="sm"
          checked={enabled}
          disabled={access.kind !== "editable"}
          aria-label={windows ? gt("Enable Windows Computer Use") : gt("Enable Mac Computer Use")}
          onCheckedChange={(checked) => updateSettings({ computerUseEnabled: checked })}
        />
      }
    />
  );
}
