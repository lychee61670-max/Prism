// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import * as HostProcess from "@t3tools/shared/HostProcess";
import * as WindowsShell from "../computerUse/WindowsDesktopShell.ts";
import { captureDesktopScreenshot, type DesktopScreenshotExec } from "./DesktopScreenshot.ts";

const ONE_BY_ONE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

describe("DesktopScreenshot", () => {
  it.effect("returns unsupported_platform on unsupported hosts (Linux)", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(captureDesktopScreenshot({})).pipe(
        Effect.provideService(HostProcess.Platform, "linux"),
        Effect.provide(WindowsShell.layer),
      );
      expect(error._tag).toBe("ServerCaptureDesktopScreenshotError");
      expect(error.failure).toBe("unsupported_platform");
    }),
  );

  it.effect("captures a PNG desktop screenshot on Windows via PowerShell", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(2_000);
      const calls: Array<Record<string, unknown>> = [];
      const request: WindowsShell.WindowsDesktopShell["Service"]["request"] = async (payload) => {
        calls.push(payload);
        await NodeFSP.writeFile(String(payload.rawPngPath), ONE_BY_ONE_PNG);
        return { ok: true, mimeType: "image/png", width: 1920, height: 1080 };
      };

      const result = yield* captureDesktopScreenshot({ display: 2, maxWidth: 1920 }).pipe(
        Effect.provideService(WindowsShell.WindowsDesktopShell, { request }),
        Effect.provideService(HostProcess.Platform, "win32"),
      );

      expect(result.mimeType).toBe("image/png");
      expect(result.width).toBe(1920);
      expect(result.height).toBe(1080);
      expect(result.byteLength).toBe(ONE_BY_ONE_PNG.byteLength);
      expect(result.capturedAt).toBe("1970-01-01T00:00:02.000Z");
      expect(result.dataUrl).toBe(`data:image/png;base64,${ONE_BY_ONE_PNG.toString("base64")}`);
      expect(calls[0]).toMatchObject({ op: "desktopScreenshot", display: 2, maxWidth: 1920 });
    }),
  );

  it.effect("reads the optimized JPEG on Windows when resized or compressed", () =>
    Effect.gen(function* () {
      const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      const request: WindowsShell.WindowsDesktopShell["Service"]["request"] = async (payload) => {
        await NodeFSP.writeFile(String(payload.optimizedJpgPath), fakeJpeg);
        return { ok: true, mimeType: "image/jpeg", width: 1280, height: 720 };
      };

      const result = yield* captureDesktopScreenshot({ maxWidth: 1280 }).pipe(
        Effect.provideService(WindowsShell.WindowsDesktopShell, { request }),
        Effect.provideService(HostProcess.Platform, "win32"),
      );

      expect(result.mimeType).toBe("image/jpeg");
      expect(result.width).toBe(1280);
      expect(result.height).toBe(720);
      expect(result.byteLength).toBe(fakeJpeg.byteLength);
    }),
  );

  it.effect("maps Windows locked-desktop errors to permission_denied", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(captureDesktopScreenshot({})).pipe(
        Effect.provideService(WindowsShell.WindowsDesktopShell, {
          request: () =>
            Promise.resolve({
              ok: false,
              message: "System.ComponentModel.Win32Exception: The handle is invalid",
            }),
        }),
        Effect.provideService(HostProcess.Platform, "win32"),
      );

      expect(error._tag).toBe("ServerCaptureDesktopScreenshotError");
      expect(error.failure).toBe("permission_denied");
    }),
  );

  it.effect("captures a PNG desktop screenshot on macOS and returns dimensions + data URL", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(1_000);
      const calls: Array<{ file: string; args: ReadonlyArray<string> }> = [];
      const mockExec: DesktopScreenshotExec = async (file, args) => {
        calls.push({ file, args });
        if (file === "/usr/sbin/screencapture") {
          const outPath = args[args.length - 1]!;
          await NodeFSP.writeFile(outPath, ONE_BY_ONE_PNG);
          return { stdout: "", stderr: "" };
        }
        if (file === "/usr/bin/sips" && args.includes("-g")) {
          return {
            stdout: "  pixelWidth: 1440\n  pixelHeight: 900\n",
            stderr: "",
          };
        }
        return { stdout: "", stderr: "" };
      };

      const result = yield* captureDesktopScreenshot({ display: 1, maxWidth: 1920 }, mockExec).pipe(
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provide(WindowsShell.layer),
      );

      expect(result.mimeType).toBe("image/png");
      expect(result.width).toBe(1440);
      expect(result.height).toBe(900);
      expect(result.byteLength).toBe(ONE_BY_ONE_PNG.byteLength);
      expect(result.capturedAt).toBe("1970-01-01T00:00:01.000Z");
      expect(result.dataUrl).toBe(`data:image/png;base64,${ONE_BY_ONE_PNG.toString("base64")}`);
      expect(calls[0]?.file).toBe("/usr/sbin/screencapture");
      expect(calls[0]?.args).toContain("-D");
      expect(calls[0]?.args).toContain("1");
    }),
  );

  it.effect("maps screen recording denial to permission_denied", () =>
    Effect.gen(function* () {
      const mockExec: DesktopScreenshotExec = async () => {
        throw Object.assign(new Error("could not create image from display"), {
          stderr: "screencapture: could not create image from display (Screen Recording denied)",
        });
      };

      const error = yield* Effect.flip(captureDesktopScreenshot({}, mockExec)).pipe(
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provide(WindowsShell.layer),
      );

      expect(error._tag).toBe("ServerCaptureDesktopScreenshotError");
      expect(error.failure).toBe("permission_denied");
    }),
  );
});
