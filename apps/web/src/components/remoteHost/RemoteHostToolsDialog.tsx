import { useEffect, useRef, useState } from "react";
import {
  type EnvironmentId,
  type FilesystemListDirectoryEntry,
  type FilesystemListDirectoryResult,
  PRIMARY_LOCAL_ENVIRONMENT_ID,
  type ServerCaptureDesktopScreenshotResult,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { T, useGT } from "gt-react";
import {
  AlertCircleIcon,
  ArrowUpIcon,
  CameraIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  HardDriveIcon,
  HomeIcon,
  Link2Icon,
  MonitorIcon,
  PaperclipIcon,
  RefreshCwIcon,
  SendHorizontalIcon,
} from "lucide-react";

import { useStableCallback } from "~/hooks/useStableCallback";

import { cn } from "~/lib/utils";
import { type EnvironmentPresentation, useEnvironments } from "~/state/environments";
import { filesystemEnvironment } from "~/state/filesystem";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  type RemoteHostToolsTab,
  dispatchRemoteChatAttachment,
  dispatchRemoteChatPathInsert,
  subscribeRemoteHostTools,
  useHasActiveRemoteChatComposer,
} from "./remoteHostToolsBus";

function extractCommandErrorMessage(cause: Cause.Cause<unknown>, fallback: string): string {
  const squashed = Cause.squash(cause);
  if (squashed instanceof Error && squashed.message.trim().length > 0) {
    return squashed.message;
  }
  if (
    typeof squashed === "object" &&
    squashed !== null &&
    "message" in squashed &&
    typeof squashed.message === "string" &&
    squashed.message.trim().length > 0
  ) {
    return squashed.message;
  }
  return fallback;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(1)} GB`;
}

function formatShortTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function buildBreadcrumbs(
  dirPath: string,
): ReadonlyArray<{ readonly label: string; readonly path: string }> {
  const normalized = dirPath.replace(/\\/g, "/");
  if (normalized === "/" || normalized.length === 0) {
    return [{ label: "/", path: "/" }];
  }
  const driveMatch = /^([a-zA-Z]:)(?:\/(.*))?$/.exec(normalized);
  if (driveMatch) {
    const drive = driveMatch[1]!;
    const rest = (driveMatch[2] ?? "").split("/").filter((part) => part.length > 0);
    const crumbs: Array<{ readonly label: string; readonly path: string }> = [
      { label: `${drive}\\`, path: `${drive}\\` },
    ];
    let acc = drive;
    for (const segment of rest) {
      acc = `${acc}\\${segment}`;
      crumbs.push({ label: segment, path: acc });
    }
    return crumbs;
  }
  const isPosixAbsolute = normalized.startsWith("/");
  const segments = normalized.split("/").filter((part) => part.length > 0);
  const crumbs: Array<{ readonly label: string; readonly path: string }> = [];
  if (isPosixAbsolute) {
    crumbs.push({ label: "/", path: "/" });
  }
  let acc = "";
  for (const segment of segments) {
    acc = isPosixAbsolute ? `${acc}/${segment}` : acc ? `${acc}/${segment}` : segment;
    crumbs.push({ label: segment, path: acc });
  }
  return crumbs;
}

export function environmentSupportsDesktopScreenshot(
  environment: EnvironmentPresentation,
): boolean {
  if (environment.connection.phase !== "connected") return false;
  const descriptor = environment.serverConfig?.environment;
  if (!descriptor) return false;
  if (descriptor.capabilities.desktopScreenshot !== undefined) {
    return descriptor.capabilities.desktopScreenshot;
  }
  return descriptor.platform.os === "darwin";
}

export function environmentSupportsFilesystemList(environment: EnvironmentPresentation): boolean {
  if (environment.connection.phase !== "connected") return false;
  const descriptor = environment.serverConfig?.environment;
  if (!descriptor) return false;
  return descriptor.capabilities.filesystemListDirectory === true;
}

export function environmentSupportsComputerUse(environment: EnvironmentPresentation): boolean {
  if (environment.connection.phase !== "connected") return false;
  const descriptor = environment.serverConfig?.environment;
  if (!descriptor) return false;
  if (descriptor.capabilities.computerUse !== undefined) {
    return descriptor.capabilities.computerUse;
  }
  return descriptor.platform.os === "darwin" || descriptor.platform.os === "windows";
}

function pickDefaultEnvironment(
  connected: ReadonlyArray<EnvironmentPresentation>,
  requestedId?: EnvironmentId,
  preferredTab?: RemoteHostToolsTab,
): EnvironmentPresentation | null {
  if (requestedId) {
    const match = connected.find((env) => env.environmentId === requestedId);
    if (match) return match;
  }
  if (preferredTab === "screenshot") {
    const remoteMac = connected.find(
      (env) =>
        env.environmentId !== PRIMARY_LOCAL_ENVIRONMENT_ID &&
        environmentSupportsDesktopScreenshot(env),
    );
    if (remoteMac) return remoteMac;
    const anyMac = connected.find(environmentSupportsDesktopScreenshot);
    if (anyMac) return anyMac;
  }
  const remoteEnv = connected.find((env) => env.environmentId !== PRIMARY_LOCAL_ENVIRONMENT_ID);
  return remoteEnv ?? connected[0] ?? null;
}

export function RemoteHostToolsDialogHost() {
  const gt = useGT();
  const { environments } = useEnvironments();
  const connectedEnvironments = environments.filter(
    (env) =>
      env.connection.phase === "connected" &&
      (environmentSupportsDesktopScreenshot(env) || environmentSupportsFilesystemList(env)),
  );

  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<RemoteHostToolsTab>("screenshot");
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(null);

  // Screenshot tab state
  const [screenshot, setScreenshot] = useState<ServerCaptureDesktopScreenshotResult | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [copiedImage, setCopiedImage] = useState(false);

  // System folders tab state
  const [listing, setListing] = useState<FilesystemListDirectoryResult | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [filterQuery, setFilterQuery] = useState("");
  const [includeHidden, setIncludeHidden] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const listingRequestIdRef = useRef(0);

  const captureDesktopCommand = useAtomCommand(serverEnvironment.captureDesktopScreenshot, {
    reportFailure: false,
  });
  const listDirectoryCommand = useAtomCommand(filesystemEnvironment.listDirectory, {
    reportFailure: false,
  });

  const selectedEnvironment =
    (selectedEnvironmentId
      ? connectedEnvironments.find((env) => env.environmentId === selectedEnvironmentId)
      : undefined) ?? pickDefaultEnvironment(connectedEnvironments, undefined, activeTab);

  const activeEnvironmentId = selectedEnvironment?.environmentId ?? null;
  const supportsScreenshot = selectedEnvironment
    ? environmentSupportsDesktopScreenshot(selectedEnvironment)
    : false;
  const supportsFiles = selectedEnvironment
    ? environmentSupportsFilesystemList(selectedEnvironment)
    : false;
  const hostOs = selectedEnvironment?.serverConfig?.environment.platform.os ?? null;
  const isDarwinHost = hostOs === "darwin";
  const isWindowsHost = hostOs === "windows";
  const canSendToChat = useHasActiveRemoteChatComposer();

  const runCapture = useStableCallback(async (envId: EnvironmentId) => {
    setIsCapturing(true);
    setCaptureError(null);
    const result = await captureDesktopCommand({
      environmentId: envId,
      input: { maxWidth: 1920 },
    });
    setIsCapturing(false);
    if (AsyncResult.isSuccess(result)) {
      setScreenshot(result.value);
    } else {
      setCaptureError(
        extractCommandErrorMessage(result.cause, gt("Failed to capture desktop screenshot.")),
      );
    }
  });

  const loadDirectory = useStableCallback(
    async (envId: EnvironmentId, targetPath?: string, hiddenOverride?: boolean) => {
      const requestId = ++listingRequestIdRef.current;
      setIsLoadingFiles(true);
      setFilesError(null);
      const result = await listDirectoryCommand({
        environmentId: envId,
        input: {
          ...(targetPath ? { path: targetPath } : {}),
          includeHidden: hiddenOverride ?? includeHidden,
        },
      });
      if (listingRequestIdRef.current !== requestId) return;
      setIsLoadingFiles(false);
      if (AsyncResult.isSuccess(result)) {
        setListing(result.value);
        setPathInput(result.value.path);
        setFilterQuery("");
      } else {
        setFilesError(
          extractCommandErrorMessage(result.cause, gt("Failed to load directory contents.")),
        );
      }
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to module-level remote host tools open bus
  useEffect(() => {
    return subscribeRemoteHostTools((request) => {
      const targetTab = request.tab ?? "screenshot";
      const chosen = pickDefaultEnvironment(
        connectedEnvironments,
        request.environmentId,
        targetTab,
      );
      const resolvedTab: RemoteHostToolsTab =
        targetTab === "screenshot" && chosen && !environmentSupportsDesktopScreenshot(chosen)
          ? "files"
          : targetTab;

      setSelectedEnvironmentId(chosen?.environmentId ?? null);
      setActiveTab(resolvedTab);
      setScreenshot(null);
      setCaptureError(null);
      setListing(null);
      setFilesError(null);
      setOpen(true);

      if (chosen) {
        if (resolvedTab === "screenshot" && environmentSupportsDesktopScreenshot(chosen)) {
          void runCapture(chosen.environmentId);
        } else if (resolvedTab === "files" && environmentSupportsFilesystemList(chosen)) {
          void loadDirectory(chosen.environmentId, request.initialPath);
        }
      }
    });
  }, [connectedEnvironments, loadDirectory, runCapture]);

  const handleSelectEnvironment = (env: EnvironmentPresentation) => {
    setSelectedEnvironmentId(env.environmentId);
    setScreenshot(null);
    setCaptureError(null);
    setListing(null);
    setFilesError(null);
    const nextTab: RemoteHostToolsTab =
      activeTab === "screenshot" && !environmentSupportsDesktopScreenshot(env)
        ? "files"
        : activeTab;
    setActiveTab(nextTab);
    if (nextTab === "screenshot" && environmentSupportsDesktopScreenshot(env)) {
      void runCapture(env.environmentId);
    } else if (nextTab === "files" && environmentSupportsFilesystemList(env)) {
      void loadDirectory(env.environmentId);
    }
  };

  const handleTabChange = (nextTab: RemoteHostToolsTab) => {
    setActiveTab(nextTab);
    if (!activeEnvironmentId) return;
    if (nextTab === "screenshot" && !screenshot && !isCapturing && supportsScreenshot) {
      void runCapture(activeEnvironmentId);
    }
    if (nextTab === "files" && !listing && !isLoadingFiles && supportsFiles) {
      void loadDirectory(activeEnvironmentId);
    }
  };

  const handleDownloadScreenshot = () => {
    if (!screenshot) return;
    const ext = screenshot.mimeType === "image/png" ? "png" : "jpg";
    const safeLabel = (selectedEnvironment?.label ?? "mac").replace(/[^a-zA-Z0-9_-]+/g, "-");
    const timestamp = screenshot.capturedAt.replace(/[:.]/g, "-");
    const link = document.createElement("a");
    link.href = screenshot.dataUrl;
    link.download = `${safeLabel}-desktop-${timestamp}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleCopyScreenshot = async () => {
    if (!screenshot) return;
    const reportCopyFailure = () => {
      toastManager.add({
        type: "error",
        title: gt("Could not copy screenshot"),
        description: gt("Use Download to save the image instead."),
      });
    };
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
      reportCopyFailure();
      return;
    }
    try {
      const response = await fetch(screenshot.dataUrl);
      const blob = await response.blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      setCopiedImage(true);
      setTimeout(() => setCopiedImage(false), 1800);
    } catch {
      reportCopyFailure();
    }
  };

  const handleAttachScreenshotToChat = async () => {
    if (!screenshot) return;
    try {
      const response = await fetch(screenshot.dataUrl);
      const blob = await response.blob();
      const ext = screenshot.mimeType === "image/png" ? "png" : "jpg";
      const safeLabel = (selectedEnvironment?.label ?? "remote").replace(/[^a-zA-Z0-9_-]+/g, "-");
      const timestamp = screenshot.capturedAt.replace(/[:.]/g, "-");
      const file = new File([blob], `${safeLabel}-desktop-${timestamp}.${ext}`, {
        type: screenshot.mimeType,
      });
      if (await dispatchRemoteChatAttachment(file)) {
        setOpen(false);
        toastManager.add({
          type: "success",
          title: gt("Screenshot attached to chat"),
        });
        return;
      }
      toastManager.add({
        type: "warning",
        title: gt("No active chat composer"),
        description: gt("Open a chat thread first, then attach the screenshot."),
      });
    } catch {
      toastManager.add({
        type: "error",
        title: gt("Could not attach screenshot"),
      });
    }
  };

  const handleInsertEntryPathInChat = (fullPath: string) => {
    if (dispatchRemoteChatPathInsert(fullPath)) {
      setOpen(false);
      return;
    }
    toastManager.add({
      type: "warning",
      title: gt("No active chat composer"),
      description: gt("Open a chat thread first, then insert the path."),
    });
  };

  const handleCopyEntryPath = async (fullPath: string) => {
    try {
      await navigator.clipboard.writeText(fullPath);
      setCopiedPath(fullPath);
      setTimeout(() => {
        setCopiedPath((current) => (current === fullPath ? null : current));
      }, 1500);
    } catch {
      toastManager.add({
        type: "error",
        title: gt("Could not copy path"),
      });
    }
  };

  const handleEntryClick = (entry: FilesystemListDirectoryEntry) => {
    if (!activeEnvironmentId || entry.kind !== "directory") return;
    void loadDirectory(activeEnvironmentId, entry.fullPath);
  };

  const handlePathSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeEnvironmentId) return;
    const trimmed = pathInput.trim();
    void loadDirectory(activeEnvironmentId, trimmed.length > 0 ? trimmed : undefined);
  };

  const handleToggleHidden = () => {
    const nextHidden = !includeHidden;
    setIncludeHidden(nextHidden);
    if (activeEnvironmentId) {
      void loadDirectory(activeEnvironmentId, listing?.path ?? undefined, nextHidden);
    }
  };

  const query = filterQuery.trim().toLowerCase();
  const filteredEntries = !listing
    ? []
    : query
      ? listing.entries.filter((entry) => entry.name.toLowerCase().includes(query))
      : listing.entries;

  const breadcrumbs = listing ? buildBreadcrumbs(listing.path) : [];

  const homeShortcutPath = listing?.homePath ?? "~";
  const homeShortcutLabel = gt("Home", { $context: "user home directory" });
  const pathSep = isWindowsHost ? "\\" : "/";
  const joinHomeChild = (child: string) =>
    homeShortcutPath === "~"
      ? `~/${child}`
      : `${homeShortcutPath.replace(/[\\/]+$/, "")}${pathSep}${child}`;
  const windowsDriveRoot =
    isWindowsHost && listing?.homePath && /^[a-zA-Z]:/.test(listing.homePath)
      ? `${listing.homePath.slice(0, 2)}\\`
      : "C:\\";
  const quickShortcuts: Array<{ readonly label: string; readonly path: string }> = [
    { label: homeShortcutLabel, path: homeShortcutPath },
    {
      label: gt("Desktop", { $context: "Desktop folder" }),
      path: joinHomeChild("Desktop"),
    },
    {
      label: gt("Documents"),
      path: joinHomeChild("Documents"),
    },
    {
      label: gt("Downloads"),
      path: joinHomeChild("Downloads"),
    },
    ...(isDarwinHost ? [{ label: gt("Applications"), path: "/Applications" }] : []),
    {
      label: isWindowsHost ? windowsDriveRoot : gt("Root"),
      path: isWindowsHost ? windowsDriveRoot : "/",
    },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPopup className="max-w-4xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MonitorIcon className="size-4 text-primary" aria-hidden />
              <DialogTitle>
                <T>Remote Desktop &amp; Files</T>
              </DialogTitle>
              {selectedEnvironment ? (
                <Badge size="sm" variant="secondary">
                  {selectedEnvironment.label}
                </Badge>
              ) : null}
            </div>
          </div>
          <DialogDescription>
            <T>
              Capture a desktop screenshot or browse system folders on any connected Relay machine.
            </T>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-6 pb-3">
          <div className="flex items-center gap-1.5" role="group" aria-label={gt("Host tool tabs")}>
            <Button
              type="button"
              size="sm"
              variant={activeTab === "screenshot" ? "secondary" : "ghost"}
              aria-pressed={activeTab === "screenshot"}
              disabled={!supportsScreenshot}
              onClick={() => handleTabChange("screenshot")}
            >
              <CameraIcon className="size-3.5" aria-hidden />
              <T>Desktop screenshot</T>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeTab === "files" ? "secondary" : "ghost"}
              aria-pressed={activeTab === "files"}
              disabled={!supportsFiles}
              onClick={() => handleTabChange("files")}
            >
              <FolderOpenIcon className="size-3.5" aria-hidden />
              <T>System folders</T>
            </Button>
          </div>

          {connectedEnvironments.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1">
              {connectedEnvironments.map((env) => {
                const selected = env.environmentId === activeEnvironmentId;
                return (
                  <Button
                    key={env.environmentId}
                    type="button"
                    size="xs"
                    variant={selected ? "secondary" : "ghost"}
                    onClick={() => handleSelectEnvironment(env)}
                  >
                    {env.label}
                  </Button>
                );
              })}
            </div>
          ) : null}
        </div>

        <DialogPanel>
          {!selectedEnvironment ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <MonitorIcon className="size-8 text-muted-foreground/60" aria-hidden />
              <p className="text-sm font-medium text-foreground">
                <T>No connected environment available</T>
              </p>
              <p className="max-w-md text-xs text-muted-foreground">
                <T>
                  Pair and connect another machine in Settings → Environments to capture its desktop
                  or browse system folders.
                </T>
              </p>
            </div>
          ) : activeTab === "screenshot" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={isCapturing || !activeEnvironmentId}
                    onClick={() => {
                      if (activeEnvironmentId) void runCapture(activeEnvironmentId);
                    }}
                  >
                    {isCapturing ? (
                      <>
                        <Spinner size="sm" />
                        <T>Capturing…</T>
                      </>
                    ) : screenshot ? (
                      <>
                        <RefreshCwIcon className="size-3.5" aria-hidden />
                        <T>Refresh screenshot</T>
                      </>
                    ) : (
                      <>
                        <CameraIcon className="size-3.5" aria-hidden />
                        <T>Capture desktop</T>
                      </>
                    )}
                  </Button>

                  {screenshot ? (
                    <>
                      {canSendToChat ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleAttachScreenshotToChat()}
                        >
                          <PaperclipIcon className="size-3.5" aria-hidden />
                          <T>Attach to chat</T>
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleCopyScreenshot()}
                      >
                        {copiedImage ? (
                          <>
                            <CheckIcon className="size-3.5" aria-hidden />
                            <T>Copied</T>
                          </>
                        ) : (
                          <>
                            <CopyIcon className="size-3.5" aria-hidden />
                            <T>Copy image</T>
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleDownloadScreenshot}
                      >
                        <DownloadIcon className="size-3.5" aria-hidden />
                        <T>Download</T>
                      </Button>
                    </>
                  ) : null}
                </div>

                {screenshot ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <Badge size="sm" variant="outline">
                      {screenshot.width} × {screenshot.height}
                    </Badge>
                    <Badge size="sm" variant="outline">
                      {formatByteSize(screenshot.byteLength)}
                    </Badge>
                    <span>{formatShortTimestamp(screenshot.capturedAt)}</span>
                  </div>
                ) : null}
              </div>

              {captureError ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/5 px-3.5 py-3 text-xs text-destructive">
                  <AlertCircleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <div className="space-y-1">
                    <p className="font-medium">{captureError}</p>
                    {isDarwinHost ? (
                      <p className="text-muted-foreground">
                        <T>
                          If this Mac blocks screen capture, enable Screen Recording for Relay or
                          the host terminal in System Settings → Privacy &amp; Security → Screen
                          Recording.
                        </T>
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="relative flex min-h-72 items-center justify-center overflow-hidden rounded-xl border border-border/70 bg-muted/20">
                {screenshot ? (
                  <img
                    src={screenshot.dataUrl}
                    alt={gt("Desktop screenshot of {label}", {
                      label: selectedEnvironment.label,
                    })}
                    className="max-h-[58vh] w-full object-contain"
                  />
                ) : isCapturing ? (
                  <div className="flex flex-col items-center gap-2 py-16 text-xs text-muted-foreground">
                    <Spinner size="md" />
                    <span>
                      <T>Capturing desktop…</T>
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 py-16 text-center">
                    <CameraIcon className="size-8 text-muted-foreground/50" aria-hidden />
                    <p className="text-xs text-muted-foreground">
                      <T>Click “Capture desktop” to pull a fresh screenshot from this machine.</T>
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Quick-jump system shortcuts */}
              <div className="flex flex-wrap items-center gap-1.5">
                {quickShortcuts.map((shortcut) => {
                  const isCurrent = listing?.path === shortcut.path;
                  return (
                    <Button
                      key={shortcut.path}
                      type="button"
                      size="xs"
                      variant={isCurrent ? "secondary" : "outline"}
                      disabled={isLoadingFiles || !activeEnvironmentId}
                      onClick={() => {
                        if (activeEnvironmentId) {
                          void loadDirectory(activeEnvironmentId, shortcut.path);
                        }
                      }}
                    >
                      {shortcut.path === "/" ? (
                        <HardDriveIcon className="size-3" aria-hidden />
                      ) : shortcut.label === homeShortcutLabel ? (
                        <HomeIcon className="size-3" aria-hidden />
                      ) : (
                        <FolderIcon className="size-3" aria-hidden />
                      )}
                      {shortcut.label}
                    </Button>
                  );
                })}
              </div>

              {/* Address bar */}
              <form onSubmit={handlePathSubmit} className="flex items-center gap-1.5">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        aria-label={gt("Parent folder")}
                        disabled={isLoadingFiles || !listing?.parentPath || !activeEnvironmentId}
                        onClick={() => {
                          if (activeEnvironmentId && listing?.parentPath) {
                            void loadDirectory(activeEnvironmentId, listing.parentPath);
                          }
                        }}
                      />
                    }
                  >
                    <ArrowUpIcon className="size-3.5" aria-hidden />
                  </TooltipTrigger>
                  <TooltipPopup side="top">
                    <T>Parent folder</T>
                  </TooltipPopup>
                </Tooltip>

                <Input
                  size="sm"
                  value={pathInput}
                  onChange={(event) => setPathInput(event.target.value)}
                  placeholder={
                    isWindowsHost
                      ? gt("Enter a folder path, e.g. C:\\Users or Desktop")
                      : gt("Enter a folder path, e.g. /Applications or ~/Desktop")
                  }
                  className="flex-1"
                  aria-label={gt("Folder path")}
                />

                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={isLoadingFiles || !activeEnvironmentId}
                >
                  <T>Open</T>
                </Button>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        aria-label={gt("Refresh folder")}
                        disabled={isLoadingFiles || !activeEnvironmentId}
                        onClick={() => {
                          if (activeEnvironmentId) {
                            void loadDirectory(activeEnvironmentId, listing?.path ?? undefined);
                          }
                        }}
                      />
                    }
                  >
                    <RefreshCwIcon
                      className={cn("size-3.5", isLoadingFiles && "animate-spin")}
                      aria-hidden
                    />
                  </TooltipTrigger>
                  <TooltipPopup side="top">
                    <T>Refresh folder</T>
                  </TooltipPopup>
                </Tooltip>
              </form>

              {/* Breadcrumbs + filter + hidden toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 text-xs text-muted-foreground">
                  {breadcrumbs.map((crumb, index) => (
                    <span key={crumb.path} className="inline-flex items-center gap-0.5">
                      {index > 0 ? (
                        <ChevronRightIcon className="size-3 opacity-60" aria-hidden />
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          if (activeEnvironmentId) {
                            void loadDirectory(activeEnvironmentId, crumb.path);
                          }
                        }}
                        className={cn(
                          "rounded px-1 py-0.5 transition-colors hover:bg-muted hover:text-foreground",
                          index === breadcrumbs.length - 1 && "font-medium text-foreground",
                        )}
                      >
                        {crumb.label}
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="w-44">
                    <Input
                      size="sm"
                      value={filterQuery}
                      onChange={(event) => setFilterQuery(event.target.value)}
                      placeholder={gt("Filter…")}
                      aria-label={gt("Filter current folder")}
                    />
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant={includeHidden ? "secondary" : "outline"}
                    aria-pressed={includeHidden}
                    onClick={handleToggleHidden}
                  >
                    {includeHidden ? (
                      <EyeIcon className="size-3" aria-hidden />
                    ) : (
                      <EyeOffIcon className="size-3" aria-hidden />
                    )}
                    <T>Hidden</T>
                  </Button>
                </div>
              </div>

              {filesError ? (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-xs text-destructive">
                  <AlertCircleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{filesError}</span>
                </div>
              ) : null}

              {/* Directory listing */}
              <div className="max-h-[46vh] overflow-y-auto rounded-xl border border-border/70 bg-background">
                {isLoadingFiles && !listing ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                    <Spinner size="sm" />
                    <span>
                      <T>Loading folder…</T>
                    </span>
                  </div>
                ) : filteredEntries.length === 0 ? (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    {filterQuery.trim() ? (
                      <T>No matching files or folders.</T>
                    ) : (
                      <T>This folder is empty.</T>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-border/50">
                    {filteredEntries.map((entry) => {
                      const isDirectory = entry.kind === "directory";
                      const isCopied = copiedPath === entry.fullPath;
                      return (
                        <div
                          key={entry.fullPath}
                          className="group flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-muted/40"
                        >
                          {isDirectory ? (
                            <button
                              type="button"
                              onClick={() => handleEntryClick(entry)}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left font-medium text-foreground hover:text-primary"
                            >
                              <FolderIcon className="size-4 shrink-0 text-primary/80" aria-hidden />
                              <span className="truncate">{entry.name}</span>
                            </button>
                          ) : (
                            <div className="flex min-w-0 flex-1 items-center gap-2 text-foreground">
                              {entry.kind === "symlink" ? (
                                <Link2Icon
                                  className="size-4 shrink-0 text-muted-foreground"
                                  aria-hidden
                                />
                              ) : (
                                <FileIcon
                                  className="size-4 shrink-0 text-muted-foreground"
                                  aria-hidden
                                />
                              )}
                              <span className="truncate">{entry.name}</span>
                            </div>
                          )}

                          <span className="w-16 shrink-0 text-right font-mono text-2xs text-muted-foreground">
                            {entry.size !== undefined ? formatByteSize(entry.size) : "-"}
                          </span>

                          <span className="hidden w-28 shrink-0 text-right text-2xs text-muted-foreground sm:inline">
                            {entry.modifiedAt ? formatShortTimestamp(entry.modifiedAt) : "-"}
                          </span>

                          {canSendToChat ? (
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <Button
                                    type="button"
                                    size="icon-xs"
                                    variant="ghost-muted"
                                    aria-label={gt("Insert path for {name} in chat", {
                                      name: entry.name,
                                    })}
                                    onClick={() => handleInsertEntryPathInChat(entry.fullPath)}
                                  />
                                }
                              >
                                <SendHorizontalIcon className="size-3" aria-hidden />
                              </TooltipTrigger>
                              <TooltipPopup side="top">
                                <T>Insert path in chat</T>
                              </TooltipPopup>
                            </Tooltip>
                          ) : null}

                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost-muted"
                                  aria-label={gt("Copy path for {name}", { name: entry.name })}
                                  onClick={() => void handleCopyEntryPath(entry.fullPath)}
                                />
                              }
                            >
                              {isCopied ? (
                                <CheckIcon className="size-3 text-success" aria-hidden />
                              ) : (
                                <CopyIcon className="size-3" aria-hidden />
                              )}
                            </TooltipTrigger>
                            <TooltipPopup side="top">
                              {isCopied ? gt("Copied") : gt("Copy path")}
                            </TooltipPopup>
                          </Tooltip>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {listing ? (
                <div className="flex items-center justify-between text-2xs text-muted-foreground">
                  <span>
                    {gt("{count, plural, one {{count} item} other {{count} items}}", {
                      count: filteredEntries.length,
                    })}
                  </span>
                  {listing.truncated ? (
                    <span>
                      <T>Showing first 500 items.</T>
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
