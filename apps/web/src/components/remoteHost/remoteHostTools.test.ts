import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import type { EnvironmentPresentation } from "~/state/environments";
import {
  buildBreadcrumbs,
  environmentSupportsComputerUse,
  environmentSupportsDesktopScreenshot,
  environmentSupportsFilesystemList,
} from "./RemoteHostToolsDialog";
import {
  dispatchRemoteChatAttachment,
  dispatchRemoteChatPathInsert,
  hasActiveRemoteChatComposer,
  subscribeRemoteChatAttachment,
  subscribeRemoteChatPathInsert,
} from "./remoteHostToolsBus";

function makeEnvironment(input: {
  readonly phase: EnvironmentPresentation["connection"]["phase"];
  readonly os: "darwin" | "windows" | "linux";
  readonly desktopScreenshot?: boolean;
  readonly filesystemListDirectory?: boolean;
  readonly computerUse?: boolean;
}): EnvironmentPresentation {
  return {
    environmentId: EnvironmentId.make("env-peer"),
    label: "Peer Machine",
    connection: {
      phase: input.phase,
      error: null,
    },
    serverConfig: {
      environment: {
        environmentId: EnvironmentId.make("env-peer"),
        label: "Peer Machine",
        platform: { os: input.os, arch: "arm64" },
        serverVersion: "0.0.0",
        capabilities: {
          terminal: true,
          ...(input.desktopScreenshot !== undefined
            ? { desktopScreenshot: input.desktopScreenshot }
            : {}),
          filesystemListDirectory: input.filesystemListDirectory ?? false,
          ...(input.computerUse !== undefined ? { computerUse: input.computerUse } : {}),
        },
      },
    },
  } as unknown as EnvironmentPresentation;
}

describe("buildBreadcrumbs", () => {
  it("builds POSIX breadcrumbs for macOS and Linux paths", () => {
    expect(buildBreadcrumbs("/")).toEqual([{ label: "/", path: "/" }]);
    expect(buildBreadcrumbs("/Users/sylvian/Desktop")).toEqual([
      { label: "/", path: "/" },
      { label: "Users", path: "/Users" },
      { label: "sylvian", path: "/Users/sylvian" },
      { label: "Desktop", path: "/Users/sylvian/Desktop" },
    ]);
  });

  it("builds Windows drive-letter breadcrumbs", () => {
    expect(buildBreadcrumbs("C:\\")).toEqual([{ label: "C:\\", path: "C:\\" }]);
    expect(buildBreadcrumbs("C:\\Users\\Sylvian\\Desktop")).toEqual([
      { label: "C:\\", path: "C:\\" },
      { label: "Users", path: "C:\\Users" },
      { label: "Sylvian", path: "C:\\Users\\Sylvian" },
      { label: "Desktop", path: "C:\\Users\\Sylvian\\Desktop" },
    ]);
  });
});

describe("remote host capability helpers", () => {
  it("reports screenshot, filesystem, and Computer Use capabilities by platform and connection state", () => {
    const mac = makeEnvironment({
      phase: "connected",
      os: "darwin",
      desktopScreenshot: true,
      filesystemListDirectory: true,
    });
    expect(environmentSupportsDesktopScreenshot(mac)).toBe(true);
    expect(environmentSupportsFilesystemList(mac)).toBe(true);
    expect(environmentSupportsComputerUse(mac)).toBe(true);

    const winWithFiles = makeEnvironment({
      phase: "connected",
      os: "windows",
      desktopScreenshot: false,
      filesystemListDirectory: true,
      computerUse: false,
    });
    expect(environmentSupportsDesktopScreenshot(winWithFiles)).toBe(false);
    expect(environmentSupportsFilesystemList(winWithFiles)).toBe(true);
    expect(environmentSupportsComputerUse(winWithFiles)).toBe(false);

    const winWithCaps = makeEnvironment({
      phase: "connected",
      os: "windows",
      desktopScreenshot: true,
      filesystemListDirectory: true,
      computerUse: true,
    });
    expect(environmentSupportsDesktopScreenshot(winWithCaps)).toBe(true);
    expect(environmentSupportsComputerUse(winWithCaps)).toBe(true);

    const winLegacyFallback = makeEnvironment({
      phase: "connected",
      os: "windows",
      filesystemListDirectory: true,
    });
    expect(environmentSupportsDesktopScreenshot(winLegacyFallback)).toBe(false);
    expect(environmentSupportsComputerUse(winLegacyFallback)).toBe(false);

    const linuxWithComputerUse = makeEnvironment({
      phase: "connected",
      os: "linux",
      computerUse: true,
    });
    expect(environmentSupportsComputerUse(linuxWithComputerUse)).toBe(true);

    const linuxWithoutComputerUse = makeEnvironment({
      phase: "connected",
      os: "linux",
    });
    expect(environmentSupportsComputerUse(linuxWithoutComputerUse)).toBe(false);

    const offlineMac = makeEnvironment({
      phase: "offline",
      os: "darwin",
      desktopScreenshot: true,
      filesystemListDirectory: true,
    });
    expect(environmentSupportsDesktopScreenshot(offlineMac)).toBe(false);
    expect(environmentSupportsFilesystemList(offlineMac)).toBe(false);
    expect(environmentSupportsComputerUse(offlineMac)).toBe(false);
  });
});

describe("remoteHostToolsBus chat composer bridge", () => {
  it("dispatches screenshots and paths to the active composer and propagates rejection", async () => {
    expect(hasActiveRemoteChatComposer()).toBe(false);
    const file = new File(["png"], "mac-desktop.png", { type: "image/png" });
    expect(await dispatchRemoteChatAttachment(file)).toBe(false);
    expect(dispatchRemoteChatPathInsert("/Users/sylvian/Desktop")).toBe(false);

    const onAttach = vi.fn(async () => true);
    const onPath = vi.fn(() => true);
    const unsubAttach = subscribeRemoteChatAttachment(onAttach);
    const unsubPath = subscribeRemoteChatPathInsert(onPath);

    try {
      expect(hasActiveRemoteChatComposer()).toBe(true);
      expect(await dispatchRemoteChatAttachment(file)).toBe(true);
      expect(onAttach).toHaveBeenCalledWith(file);

      expect(dispatchRemoteChatPathInsert("C:\\Users\\Sylvian\\Documents")).toBe(true);
      expect(onPath).toHaveBeenCalledWith("C:\\Users\\Sylvian\\Documents");

      onAttach.mockResolvedValueOnce(false);
      onPath.mockReturnValueOnce(false);
      expect(await dispatchRemoteChatAttachment(file)).toBe(false);
      expect(dispatchRemoteChatPathInsert("C:\\Users\\Sylvian\\Documents")).toBe(false);
    } finally {
      unsubAttach();
      unsubPath();
    }

    expect(hasActiveRemoteChatComposer()).toBe(false);
  });
});
