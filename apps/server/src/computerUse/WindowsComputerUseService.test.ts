import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";

import { makeScreenshotScopes } from "./ComputerUseService.ts";
import {
  makeWindowsComputerUseService,
  parseWindowsKeyCombo,
} from "./WindowsComputerUseService.ts";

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
    expect(parseWindowsKeyCombo("delete")?.keyCode).toBe(0x08);
    expect(parseWindowsKeyCombo("forwarddelete")?.keyCode).toBe(0x2e);
    expect(parseWindowsKeyCombo("ctrl+/")?.keyCode).toBe(0xbf);
    expect(parseWindowsKeyCombo("hyper+c")).toBeNull();
    expect(parseWindowsKeyCombo("ctrl+nope")).toBeNull();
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
      const service = makeWindowsComputerUseService();
      const error = yield* service.screenInfo({ includeApps: false }).pipe(Effect.flip);
      expect(error.code).toBe("unsupported_platform");
    }).pipe(Effect.provideService(HostProcess.Platform, "linux")),
  );

  it.effect.skipIf(!isWindows)("reads live screen info and captures a screenshot on Windows", () =>
    Effect.gen(function* () {
      const service = makeWindowsComputerUseService();
      const info = yield* service.screenInfo({ includeApps: true });
      expect(info.screenWidth).toBeGreaterThan(0);
      expect(info.screenHeight).toBeGreaterThan(0);
      expect(Array.isArray(info.runningApps)).toBe(true);

      const shot = yield* service.screenshot({ maxDimension: 640 }, "live-test");
      expect(Math.max(shot.imageWidth, shot.imageHeight)).toBeLessThanOrEqual(640);
      expect(shot.screenshot.mimeType).toBe("image/png");
      expect(shot.screenshot.data.length).toBeGreaterThan(0);
    }),
  );
});
