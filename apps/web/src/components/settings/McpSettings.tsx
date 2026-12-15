import type { EnvironmentId, McpServerConfig } from "@t3tools/contracts";
import { PlusIcon, TerminalIcon, GlobeIcon, ExternalLinkIcon, MonitorIcon } from "lucide-react";
import { useState } from "react";
import { T, useGT, Var } from "gt-react";

import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import type { EnvironmentPresentation } from "../../state/environments";
import { useEnvironmentSessionState } from "../../state/session";
import { openUseInAnotherApp } from "../mcp/UseInAnotherAppDialog";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { McpServerDialog } from "./McpServerDialog";
import { formatMcpServerSummary } from "./McpServerDialog.logic";
import {
  classifyProviderEnvironmentAccess,
  resolveRemoteOperateAccess,
} from "./ProviderSettingsPanel.logic";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

export function McpSettingsPanel() {
  const setting = useSearchableSetting();
  const { scope, environment } = useSettingsScope();
  const connected = environment?.connection.phase === "connected";

  return (
    <SettingsPageContainer>
      {connected &&
      environment.serverConfig !== null &&
      environment.serverConfig.mcpServerSettings !== true ? (
        <>
          <SettingsSection {...setting("mcp-servers")}>
            <p className="px-4 py-3 text-sm text-muted-foreground">
              <T>
                Update Relay on <Var>{environment.label}</Var> to manage its MCP servers.
              </T>
            </p>
          </SettingsSection>
          <RelayMcpEndpointSection environmentId={environment.environmentId} />
        </>
      ) : connected ? (
        <EnvironmentMcpSettings
          key={environment.environmentId}
          environment={environment}
          projectScoped={scope.kind === "project" || scope.kind === "checkout"}
        />
      ) : (
        <SettingsSection {...setting("mcp-servers")}>
          <p className="px-4 py-3 text-sm text-muted-foreground">
            <T>Connect an environment to manage its MCP servers.</T>
          </p>
        </SettingsSection>
      )}
    </SettingsPageContainer>
  );
}

function EnvironmentMcpSettings({
  environment,
  projectScoped,
}: {
  readonly environment: EnvironmentPresentation;
  readonly projectScoped: boolean;
}) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const environmentId = environment.environmentId;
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
  const readOnly = access.kind !== "editable" || projectScoped;
  const mcpServers = useEnvironmentSettings(environmentId, (settings) => settings.mcpServers);
  const computerUseEnabled = useEnvironmentSettings(
    environmentId,
    (settings) => settings.computerUseEnabled,
  );
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const platformOs = environment.serverConfig?.environment.platform.os;
  const [dialog, setDialog] = useState<
    null | { readonly mode: "add" } | { readonly mode: "edit"; readonly name: string }
  >(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const entries = Object.entries(mcpServers).toSorted(([left], [right]) =>
    left.localeCompare(right),
  );
  const existingNames = new Set(entries.map(([name]) => name));
  const editingConfig = dialog?.mode === "edit" ? mcpServers[dialog.name] : undefined;
  const editing =
    dialog?.mode === "edit" && editingConfig !== undefined
      ? { name: dialog.name, config: editingConfig }
      : undefined;

  const toggleServer = (name: string, config: McpServerConfig, enabled: boolean) => {
    updateSettings({
      mcpServers: {
        [name]: { ...config, enabled },
      },
    });
  };

  const removeServer = (name: string) => {
    updateSettings({ mcpServers: { [name]: null } });
    setRemoving(null);
  };

  return (
    <>
      {(platformOs === "darwin" || platformOs === "windows") && (
        <SettingsSection {...setting("mcp-computer-use")}>
          {projectScoped ? (
            <p className="px-4 pt-3 text-xs text-muted-foreground">
              <T>Environment-wide setting. Select an environment to change it.</T>
            </p>
          ) : null}
          <SettingsRow
            title={
              <span className="inline-flex items-center gap-2">
                <MonitorIcon className="size-3.5 text-muted-foreground" aria-hidden />
                <span>
                  {platformOs === "windows" ? gt("Windows Computer Use") : gt("Mac Computer Use")}
                </span>
                <Badge variant="outline" size="sm">
                  {platformOs === "windows" ? "Windows" : "macOS"}
                </Badge>
              </span>
            }
            description={
              platformOs === "windows"
                ? gt(
                    "Expose built-in Windows screenshot, mouse, keyboard, and app-control MCP tools to agent sessions (works with Codex and local vision models). Relay must run in an unlocked desktop session; run it as administrator to control elevated apps.",
                  )
                : gt(
                    "Expose built-in macOS screenshot, mouse, keyboard, and app-control MCP tools to agent sessions (works with Codex and local vision models). Requires Screen Recording and Accessibility permissions in System Settings.",
                  )
            }
            control={
              <Switch
                size="sm"
                checked={computerUseEnabled}
                disabled={readOnly}
                aria-label={
                  platformOs === "windows"
                    ? gt("Enable Windows Computer Use")
                    : gt("Enable Mac Computer Use")
                }
                onCheckedChange={(checked) => updateSettings({ computerUseEnabled: checked })}
              />
            }
          />
        </SettingsSection>
      )}

      <SettingsSection
        {...setting("mcp-servers")}
        headerAction={
          !readOnly ? (
            <Button size="xs" variant="outline" onClick={() => setDialog({ mode: "add" })}>
              <PlusIcon className="size-3" aria-hidden />
              <T>Add server</T>
            </Button>
          ) : null
        }
      >
        {projectScoped ? (
          <p className="px-4 pt-3 text-xs text-muted-foreground">
            <T>Environment-wide setting. Select an environment to change it.</T>
          </p>
        ) : null}
        {entries.length === 0 ? (
          <SettingsRow
            title={gt("No MCP servers configured.")}
            description={gt(
              "Add a stdio command or HTTP MCP server to expose its tools to Codex and Antigravity sessions.",
            )}
          />
        ) : (
          entries.map(([name, config]) => {
            const Icon = config.transport === "stdio" ? TerminalIcon : GlobeIcon;
            return (
              <SettingsRow
                key={name}
                title={
                  <span className="inline-flex items-center gap-2">
                    <Icon className="size-3.5 text-muted-foreground" aria-hidden />
                    <span>{name}</span>
                    <Badge variant="outline" size="sm">
                      {config.transport === "stdio" ? "stdio" : "HTTP"}
                    </Badge>
                  </span>
                }
                description={
                  <span className="font-mono text-xs">{formatMcpServerSummary(config)}</span>
                }
                control={
                  <div className="flex items-center gap-2">
                    <Switch
                      size="sm"
                      checked={config.enabled}
                      disabled={readOnly}
                      aria-label={gt("Enable {name}", { name })}
                      onCheckedChange={(checked) => toggleServer(name, config, checked)}
                    />
                    {!readOnly ? (
                      <>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setDialog({ mode: "edit", name })}
                        >
                          <T>Edit</T>
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => setRemoving(name)}>
                          <T>Remove</T>
                        </Button>
                      </>
                    ) : null}
                  </div>
                }
              />
            );
          })
        )}
      </SettingsSection>

      <RelayMcpEndpointSection environmentId={environmentId} />

      {dialog !== null ? (
        <McpServerDialog
          environmentId={environmentId}
          environmentLabel={environment.label}
          existingNames={existingNames}
          {...(editing !== undefined ? { existing: editing } : {})}
          onClose={() => setDialog(null)}
        />
      ) : null}

      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Remove MCP server?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {removing !== null ? (
                <T>
                  <Var>{removing}</Var> will no longer be attached to new agent sessions on{" "}
                  <Var>{environment.label}</Var>.
                </T>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                if (removing !== null) removeServer(removing);
              }}
            >
              <T>Remove</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

function RelayMcpEndpointSection({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const setting = useSearchableSetting();
  const gt = useGT();
  return (
    <SettingsSection {...setting("mcp-relay-server")}>
      <SettingsRow
        title={gt("Use Relay in another app")}
        description={gt(
          "Connect external MCP clients such as Claude Desktop or Cursor to this environment.",
        )}
        control={
          <Button size="xs" variant="outline" onClick={() => openUseInAnotherApp(environmentId)}>
            <ExternalLinkIcon className="size-3" aria-hidden />
            <T>Connect app</T>
          </Button>
        }
      />
    </SettingsSection>
  );
}
