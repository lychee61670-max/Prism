// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";

import { makeScreenshotScopes, validateAppName, validateOpenUrl } from "./ComputerUseService.ts";
import {
  makeWindowsComputerUseService,
  parseWindowsKeyCombo,
} from "./WindowsComputerUseService.ts";
import * as WindowsDesktopShell from "./WindowsDesktopShell.ts";

const isWindows = HostProcess.Platform.defaultValue() === "win32";

describe("WindowsComputerUseService", () => {
  it("parses shortcuts into Win32 virtual-key codes", () => {
    expect(parseWindowsKeyCombo("ctrl+c")).toEqual({
      keyCode: 0x43,
      keyName: "c",
      modifiers: ["ctrl"],
    });
    expect(parseWindowsKeyCombo("Win + R")).toEqual({
      keyCode: 0x52,
      keyName: "r",
      modifiers: ["cmd"],
    });
    expect(parseWindowsKeyCombo("ctrl+shift+escape")).toEqual({
      keyCode: 0x1b,
      keyName: "escape",
      modifiers: ["ctrl", "shift"],
    });
    expect(parseWindowsKeyCombo("alt+f4")).toEqual({
      keyCode: 0x73,
      keyName: "f4",
      modifiers: ["alt"],
    });
    expect(parseWindowsKeyCombo("return")?.keyCode).toBe(0x0d);
    expect(parseWindowsKeyCombo("backspace")?.keyCode).toBe(0x08);
    expect(parseWindowsKeyCombo("delete")?.keyCode).toBe(0x2e);
    expect(parseWindowsKeyCombo("forwarddelete")?.keyCode).toBe(0x2e);
    expect(parseWindowsKeyCombo("ctrl+/")?.keyCode).toBe(0xbf);
    expect(parseWindowsKeyCombo("hyper+c")).toBeNull();
    expect(parseWindowsKeyCombo("ctrl+nope")).toBeNull();
  });

  it("accepts app names and absolute HTTP(S) URLs, not paths, commands, or other protocols", () => {
    for (const name of ["Google Chrome", "notepad.exe", "微信", "Notepad++", "Paint (Classic)"]) {
      expect(validateAppName(name)).toBe(name);
    }
    for (const name of [undefined, "-a", "/Applications/Safari", "App; echo", "App&", "App\n"]) {
      expect(validateAppName(name)).toMatchObject({ code: "invalid_input" });
    }
    for (const url of ["http://example.test/", "https://example.test/a?b=c"]) {
      expect(validateOpenUrl(url)).toBe(url);
    }
    for (const url of [
      undefined,
      "file:///etc/passwd",
      "javascript:void(0)",
      "custom://example.test",
      "//example.test",
      "https://",
      "https://exam\nple.test/",
    ]) {
      expect(validateOpenUrl(url)).toMatchObject({ code: "invalid_input" });
    }
  });

  it("keeps screenshot coordinate scopes per thread", () => {
    const scopes = makeScreenshotScopes();
    const screen = { screenWidth: 2560, screenHeight: 1440 };
    const info = {
      ...screen,
      cursorX: 0,
      cursorY: 0,
      frontmostApp: null,
      accessibilityTrusted: true,
      runningApps: [],
    };
    scopes.set("thread-a", { ...screen, imageWidth: 1280, imageHeight: 720 });
    scopes.set("thread-b", {
      ...screen,
      imageWidth: 400,
      imageHeight: 200,
      region: { x: 100, y: 50, width: 800, height: 400 },
    });
    expect(scopes.resolveCoords(640, 360, true, info, "thread-a")).toEqual({ x: 1280, y: 720 });
    expect(scopes.resolveCoords(200, 100, true, info, "thread-b")).toEqual({ x: 500, y: 250 });
    expect(scopes.resolveCoords(10, 20, false, info, "thread-b")).toEqual({ x: 10, y: 20 });
  });

  it.effect("rejects use on other platforms", () =>
    Effect.gen(function* () {
      const service = makeWindowsComputerUseService({
        request: () => Promise.reject(new Error("Windows helper must not run on Linux.")),
      });
      const error = yield* service.screenInfo({ includeApps: false }).pipe(Effect.flip);
      expect(error.code).toBe("unsupported_platform");
    }).pipe(Effect.provideService(HostProcess.Platform, "linux")),
  );

  it.effect("maps resized virtual desktop screenshots onto the second display", () =>
    Effect.gen(function* () {
      const service = makeWindowsComputerUseService({
        async request(payload) {
          if (payload.op === "info") {
            return {
              ok: true,
              screenWidth: 3840,
              screenHeight: 1080,
              cursorX: 2500,
              cursorY: 120,
              accessibilityTrusted: true,
            };
          }
          if (payload.op === "screenshot") {
            const png = Buffer.from("89504e470d0a1a0a0000000d494844520000050000000168", "hex");
            await NodeFSP.writeFile(String(payload.path), png);
          } else {
            expect(payload).toMatchObject({ op: "mouse", x: 2880, y: 540 });
          }
          return { ok: true };
        },
      });
      const shot = yield* service.screenshot({}, "multi-display");
      expect(shot.screenWidth).toBe(3840);
      expect(shot.imageWidth).toBe(1280);
      yield* service.mouse(
        { action: "click", x: 960, y: 180, fromScreenshot: true },
        "multi-display",
      );
    }).pipe(Effect.provideService(HostProcess.Platform, "win32")),
  );

  it.effect.skipIf(!isWindows)("reads live screen info and captures a screenshot on Windows", () =>
    Effect.gen(function* () {
      const service = makeWindowsComputerUseService(yield* WindowsDesktopShell.WindowsDesktopShell);
      const info = yield* service.screenInfo({ includeApps: true });
      expect(info.screenWidth).toBeGreaterThan(0);
      expect(info.screenHeight).toBeGreaterThan(0);
      expect(Array.isArray(info.runningApps)).toBe(true);

      const shot = yield* service.screenshot({ maxDimension: 640 }, "live-test");
      expect(Math.max(shot.imageWidth, shot.imageHeight)).toBeLessThanOrEqual(640);
      expect(shot.screenshot.mimeType).toBe("image/png");
      expect(shot.screenshot.data.length).toBeGreaterThan(0);
    }).pipe(Effect.provide(WindowsDesktopShell.layer)),
  );
});
