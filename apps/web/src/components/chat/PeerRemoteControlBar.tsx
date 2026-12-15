import {
  AuthProvidersManageScope,
  type EnvironmentId,
  resolveEnvironmentMachineKind,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, Var, useGT } from "gt-react";
import {
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  FolderOpenIcon,
  MonitorIcon,
  PlusIcon,
} from "lucide-react";

import {
  ConnectionStatusDot,
  connectionPhaseDotClassName,
  connectionPhasePingClassName,
} from "~/components/ConnectionStatusDot";
import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import {
  environmentSupportsComputerUse,
  environmentSupportsDesktopScreenshot,
  environmentSupportsFilesystemList,
} from "~/components/remoteHost/RemoteHostToolsDialog";
import { openRemoteHostTools } from "~/components/remoteHost/remoteHostToolsBus";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { toastManager } from "~/components/ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useScratchProject } from "~/hooks/useScratchProject";
import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import {
  type EnvironmentPresentation,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";

function formatPlatformTag(environment: EnvironmentPresentation, gt: ReturnType<typeof useGT>) {
  const os = environment.serverConfig?.environment.platform.os;
  if (os === "darwin") return gt("macOS");
  if (os === "windows") return gt("Windows");
  if (os === "linux") return gt("Linux");
  return null;
}

export interface PeerRemoteControlBarProps {
  readonly activeEnvironmentId: EnvironmentId;
  readonly canSwitchCurrentDraft: boolean;
  readonly onSwitchDraftEnvironment?: (environmentId: EnvironmentId) => void;
}

export function PeerRemoteControlBar({
  activeEnvironmentId,
  canSwitchCurrentDraft,
  onSwitchDraftEnvironment,
}: PeerRemoteControlBarProps) {
  const gt = useGT();
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { startScratchThread } = useScratchProject();

  const activeEnvironment =
    environments.find((environment) => environment.environmentId === activeEnvironmentId) ?? null;
  const isControllingRemote =
    primaryEnvironmentId !== null && activeEnvironmentId !== primaryEnvironmentId;

  const computerUseEnabled = useEnvironmentSettings(
    activeEnvironmentId,
    (settings) => settings.computerUseEnabled,
  );
  const canManageProviders = useEnvironmentScope(activeEnvironmentId, AuthProvidersManageScope);
  const updateSettings = useUpdateEnvironmentSettings(activeEnvironmentId);

  // Only show the peer remote control strip when another Relay machine is paired
  // or when the active thread is running on a remote peer.
  if (environments.length <= 1 && !isControllingRemote) {
    return null;
  }

  const canCaptureScreenshot =
    activeEnvironment !== null && environmentSupportsDesktopScreenshot(activeEnvironment);
  const canBrowseFiles =
    activeEnvironment !== null && environmentSupportsFilesystemList(activeEnvironment);
  const canUseComputerUse =
    canManageProviders &&
    activeEnvironment !== null &&
    environmentSupportsComputerUse(activeEnvironment);

  const activeLabel = activeEnvironment?.label ?? gt("This device");
  const activePhase = activeEnvironment?.connection.phase ?? "offline";
  const activeMachineKind = resolveEnvironmentMachineKind(activeEnvironment?.serverConfig ?? null);

  const handleSelectEnvironment = (targetEnvironmentId: EnvironmentId) => {
    if (targetEnvironmentId === activeEnvironmentId) return;
    if (canSwitchCurrentDraft && onSwitchDraftEnvironment) {
      onSwitchDraftEnvironment(targetEnvironmentId);
      return;
    }
    void startScratchThread(targetEnvironmentId);
  };

  const handleToggleComputerUse = () => {
    const nextEnabled = !computerUseEnabled;
    updateSettings(
      { computerUseEnabled: nextEnabled },
      {
        onSaved: () => {
          toastManager.add({
            type: "success",
            title: nextEnabled
              ? gt("Computer Use enabled on {label}", { label: activeLabel })
              : gt("Computer Use disabled on {label}", { label: activeLabel }),
          });
        },
        onFailed: () => {
          toastManager.add({
            type: "error",
            title: gt("Could not update Computer Use on {label}", { label: activeLabel }),
          });
        },
      },
    );
  };

  return (
    <div data-testid="peer-remote-control-bar" className="flex min-w-0 shrink-0 items-center gap-1">
      <Menu>
        <MenuTrigger
          render={
            <Button
              type="button"
              size="xs"
              variant={isControllingRemote ? "secondary" : "ghost"}
              data-testid="peer-machine-switcher"
              className="max-w-44"
              aria-label={gt("Target machine: {label}", { label: activeLabel })}
            />
          }
        >
          <ConnectionStatusDot
            dotClassName={connectionPhaseDotClassName(activePhase)}
            pingClassName={connectionPhasePingClassName(activePhase)}
          />
          <EnvironmentMachineIcon
            kind={activeMachineKind}
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="truncate">{activeLabel}</span>
          {isControllingRemote ? (
            <Badge size="sm" variant="info" className="hidden sm:inline-flex">
              <T>Remote</T>
            </Badge>
          ) : null}
          <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        </MenuTrigger>

        <MenuPopup align="end" className="min-w-60">
          <MenuGroup>
            <MenuGroupLabel>
              {canSwitchCurrentDraft ? <T>Run this chat on</T> : <T>Start a new chat on</T>}
            </MenuGroupLabel>
            {environments.map((environment) => {
              const isSelected = environment.environmentId === activeEnvironmentId;
              const isLocal = environment.environmentId === primaryEnvironmentId;
              const isConnected = environment.connection.phase === "connected";
              const osTag = formatPlatformTag(environment, gt);
              const kind = resolveEnvironmentMachineKind(environment.serverConfig ?? null);
              return (
                <MenuItem
                  key={environment.environmentId}
                  disabled={!isConnected && !isSelected}
                  onClick={() => handleSelectEnvironment(environment.environmentId)}
                >
                  <ConnectionStatusDot
                    dotClassName={connectionPhaseDotClassName(environment.connection.phase)}
                    pingClassName={connectionPhasePingClassName(environment.connection.phase)}
                  />
                  <EnvironmentMachineIcon
                    kind={kind}
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate">{environment.label}</span>
                  {isLocal ? (
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      <T>Local</T>
                    </span>
                  ) : osTag ? (
                    <span className="shrink-0 text-2xs text-muted-foreground">{osTag}</span>
                  ) : null}
                  {!isConnected ? (
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      <T>Offline</T>
                    </span>
                  ) : isSelected ? (
                    <CheckIcon className="size-3.5 shrink-0 text-primary" aria-hidden />
                  ) : null}
                </MenuItem>
              );
            })}
          </MenuGroup>

          <MenuSeparator />
          <MenuItem
            onClick={() => {
              void navigate({ to: "/settings/connections" });
            }}
          >
            <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <T>Pair another machine…</T>
          </MenuItem>
        </MenuPopup>
      </Menu>

      {canCaptureScreenshot ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                data-testid="peer-action-screenshot"
                aria-label={gt("Capture desktop screenshot of {label}", { label: activeLabel })}
                onClick={() =>
                  openRemoteHostTools({
                    environmentId: activeEnvironmentId,
                    tab: "screenshot",
                  })
                }
              />
            }
          >
            <CameraIcon className="size-3.5" aria-hidden />
          </TooltipTrigger>
          <TooltipPopup side="bottom">
            <T>
              Capture desktop screenshot (<Var>{activeLabel}</Var>)
            </T>
          </TooltipPopup>
        </Tooltip>
      ) : null}

      {canBrowseFiles ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                data-testid="peer-action-files"
                aria-label={gt("Browse files on {label}", { label: activeLabel })}
                onClick={() =>
                  openRemoteHostTools({
                    environmentId: activeEnvironmentId,
                    tab: "files",
                  })
                }
              />
            }
          >
            <FolderOpenIcon className="size-3.5" aria-hidden />
          </TooltipTrigger>
          <TooltipPopup side="bottom">
            <T>
              Browse files (<Var>{activeLabel}</Var>)
            </T>
          </TooltipPopup>
        </Tooltip>
      ) : null}

      {canUseComputerUse ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="xs"
                variant={computerUseEnabled ? "secondary" : "ghost-muted"}
                data-testid="peer-action-computer-use"
                aria-pressed={computerUseEnabled}
                aria-label={
                  computerUseEnabled
                    ? gt("Computer Use enabled on {label}", { label: activeLabel })
                    : gt("Enable Computer Use on {label}", { label: activeLabel })
                }
                onClick={handleToggleComputerUse}
              />
            }
          >
            <MonitorIcon className="size-3" aria-hidden />
            <span className="hidden md:inline">
              <T>Computer Use</T>
            </span>
          </TooltipTrigger>
          <TooltipPopup side="bottom">
            {computerUseEnabled ? (
              <T>
                Computer Use is on for <Var>{activeLabel}</Var>. Click to turn off.
              </T>
            ) : (
              <T>
                Enable Computer Use on <Var>{activeLabel}</Var> so models can control its desktop.
              </T>
            )}
          </TooltipPopup>
        </Tooltip>
      ) : null}
    </div>
  );
}
