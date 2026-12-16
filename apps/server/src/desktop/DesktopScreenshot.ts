// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  ServerCaptureDesktopScreenshotError,
  type ServerCaptureDesktopScreenshotInput,
  type ServerCaptureDesktopScreenshotResult,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import {
  WindowsDesktopShell,
  type WindowsDesktopResponse,
} from "../computerUse/WindowsDesktopShell.ts";

const DEFAULT_MAX_WIDTH = 1920;
const MIN_MAX_WIDTH = 320;
const MAX_MAX_WIDTH = 4096;
const PNG_TO_JPEG_BYTE_THRESHOLD = 1_200_000;
const COMMAND_TIMEOUT_MS = 15_000;

interface CommandResult {
  readonly stdout: string;
  readonly stderr: string;
}

export type DesktopScreenshotExec = (
  file: string,
  args: ReadonlyArray<string>,
) => Promise<CommandResult>;

const defaultExec: DesktopScreenshotExec = (file, args) =>
  new Promise((resolve, reject) => {
    NodeChildProcess.execFile(
      file,
      [...args],
      { timeout: COMMAND_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const message = stderr?.trim() || error.message;
          reject(new Error(message, { cause: error }));
          return;
        }
        resolve({ stdout: stdout ?? "", stderr: stderr ?? "" });
      },
    );
  });

function parseSipsDimensions(output: string): { width: number; height: number } | null {
  const widthMatch = /pixelWidth:\s*(\d+)/.exec(output);
  const heightMatch = /pixelHeight:\s*(\d+)/.exec(output);
  if (!widthMatch?.[1] || !heightMatch?.[1]) return null;
  const width = Number.parseInt(widthMatch[1], 10);
  const height = Number.parseInt(heightMatch[1], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

function isScreenRecordingPermissionError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("screen recording") ||
    lower.includes("not permitted") ||
    lower.includes("permission") ||
    lower.includes("could not create image from display")
  );
}

function isWindowsDesktopAccessError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("the handle is invalid") ||
    lower.includes("access is denied") ||
    lower.includes("win32exception") ||
    lower.includes("interactive desktop")
  );
}

interface WindowsCaptureResponse extends WindowsDesktopResponse {
  readonly mimeType?: "image/png" | "image/jpeg";
  readonly width?: number;
  readonly height?: number;
}

export const captureDesktopScreenshot = Effect.fn("DesktopScreenshot.capture")(function* (
  input: ServerCaptureDesktopScreenshotInput,
  exec: DesktopScreenshotExec = defaultExec,
): Effect.fn.Return<
  ServerCaptureDesktopScreenshotResult,
  ServerCaptureDesktopScreenshotError,
  WindowsDesktopShell
> {
  const platform = yield* HostProcess.Platform;
  if (platform !== "darwin" && platform !== "win32") {
    return yield* new ServerCaptureDesktopScreenshotError({
      failure: "unsupported_platform",
    });
  }

  const maxWidth = Math.min(
    MAX_MAX_WIDTH,
    Math.max(MIN_MAX_WIDTH, input.maxWidth ?? DEFAULT_MAX_WIDTH),
  );

  const tempDir = yield* Effect.tryPromise({
    try: () => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "relay-desktop-capture-")),
    catch: (cause) =>
      new ServerCaptureDesktopScreenshotError({
        failure: "capture_failed",
        detail: "Failed to allocate temporary directory for desktop screenshot.",
        cause,
      }),
  });

  const rawPngPath = NodePath.join(tempDir, "capture.png");
  const optimizedJpgPath = NodePath.join(tempDir, "capture.jpg");

  return yield* Effect.gen(function* () {
    if (platform === "win32") {
      const shell = yield* WindowsDesktopShell;
      const parsed = yield* Effect.tryPromise({
        try: async () => {
          const response: WindowsCaptureResponse = await shell.request({
            op: "desktopScreenshot",
            rawPngPath,
            optimizedJpgPath,
            maxWidth,
            jpegThreshold: PNG_TO_JPEG_BYTE_THRESHOLD,
            display: input.display,
          });
          if (!response.ok)
            throw new Error(response.message ?? "Windows desktop screenshot failed.");
          return response;
        },
        catch: (cause) => {
          const message = cause instanceof Error ? cause.message : String(cause);
          if (isWindowsDesktopAccessError(message)) {
            return new ServerCaptureDesktopScreenshotError({ failure: "permission_denied", cause });
          }
          return new ServerCaptureDesktopScreenshotError({
            failure: "capture_failed",
            detail: message || "Windows desktop screenshot failed.",
            cause,
          });
        },
      });
      if (
        (parsed.mimeType !== "image/png" && parsed.mimeType !== "image/jpeg") ||
        typeof parsed.width !== "number" ||
        typeof parsed.height !== "number" ||
        !Number.isInteger(parsed.width) ||
        !Number.isInteger(parsed.height) ||
        parsed.width <= 0 ||
        parsed.height <= 0
      ) {
        return yield* new ServerCaptureDesktopScreenshotError({
          failure: "capture_failed",
          detail: "Could not read dimensions of captured Windows screenshot.",
        });
      }

      const finalPath = parsed.mimeType === "image/jpeg" ? optimizedJpgPath : rawPngPath;
      const bytes = yield* Effect.tryPromise({
        try: () => NodeFSP.readFile(finalPath),
        catch: (cause) =>
          new ServerCaptureDesktopScreenshotError({
            failure: "capture_failed",
            detail: "Failed to read captured screenshot bytes.",
            cause,
          }),
      });

      if (bytes.byteLength <= 0) {
        return yield* new ServerCaptureDesktopScreenshotError({
          failure: "permission_denied",
        });
      }

      const dataUrl = `data:${parsed.mimeType};base64,${bytes.toString("base64")}`;
      return {
        dataUrl,
        mimeType: parsed.mimeType,
        width: parsed.width,
        height: parsed.height,
        byteLength: bytes.byteLength,
        capturedAt: DateTime.formatIso(yield* DateTime.now),
      };
    }

    const captureArgs = [
      "-x",
      "-t",
      "png",
      ...(input.display !== undefined ? ["-D", String(input.display)] : []),
      rawPngPath,
    ];

    yield* Effect.tryPromise({
      try: () => exec("/usr/sbin/screencapture", captureArgs),
      catch: (cause) => {
        const message = cause instanceof Error ? cause.message : String(cause);
        if (isScreenRecordingPermissionError(message)) {
          return new ServerCaptureDesktopScreenshotError({
            failure: "permission_denied",
            cause,
          });
        }
        return new ServerCaptureDesktopScreenshotError({
          failure: "capture_failed",
          detail: message || "screencapture failed.",
          cause,
        });
      },
    });

    const rawStat = yield* Effect.tryPromise({
      try: () => NodeFSP.stat(rawPngPath),
      catch: (cause) =>
        new ServerCaptureDesktopScreenshotError({
          failure: "permission_denied",
          cause,
        }),
    });

    if (rawStat.size <= 0) {
      return yield* new ServerCaptureDesktopScreenshotError({
        failure: "permission_denied",
      });
    }

    const rawDimsOutput = yield* Effect.tryPromise({
      try: () => exec("/usr/bin/sips", ["-g", "pixelWidth", "-g", "pixelHeight", rawPngPath]),
      catch: (cause) =>
        new ServerCaptureDesktopScreenshotError({
          failure: "capture_failed",
          detail: "Failed to inspect captured screenshot dimensions.",
          cause,
        }),
    });
    const rawDims = parseSipsDimensions(rawDimsOutput.stdout);
    if (!rawDims) {
      return yield* new ServerCaptureDesktopScreenshotError({
        failure: "capture_failed",
        detail: "Could not read dimensions of captured screenshot.",
      });
    }

    let finalPath = rawPngPath;
    let mimeType: "image/png" | "image/jpeg" = "image/png";
    let width = rawDims.width;
    let height = rawDims.height;

    const needsResize = rawDims.width > maxWidth;
    const needsJpegCompression = needsResize || rawStat.size > PNG_TO_JPEG_BYTE_THRESHOLD;

    if (needsJpegCompression) {
      const sipsArgs = [
        ...(needsResize ? ["--resampleWidth", String(maxWidth)] : []),
        "-s",
        "format",
        "jpeg",
        "-s",
        "formatOptions",
        "85",
        rawPngPath,
        "--out",
        optimizedJpgPath,
      ];
      const converted = yield* Effect.tryPromise({
        try: async () => {
          await exec("/usr/bin/sips", sipsArgs);
          const dims = await exec("/usr/bin/sips", [
            "-g",
            "pixelWidth",
            "-g",
            "pixelHeight",
            optimizedJpgPath,
          ]);
          return parseSipsDimensions(dims.stdout);
        },
        catch: () => null,
      }).pipe(Effect.orElseSucceed(() => null));

      if (converted) {
        finalPath = optimizedJpgPath;
        mimeType = "image/jpeg";
        width = converted.width;
        height = converted.height;
      }
    }

    const bytes = yield* Effect.tryPromise({
      try: () => NodeFSP.readFile(finalPath),
      catch: (cause) =>
        new ServerCaptureDesktopScreenshotError({
          failure: "capture_failed",
          detail: "Failed to read captured screenshot bytes.",
          cause,
        }),
    });

    const dataUrl = `data:${mimeType};base64,${bytes.toString("base64")}`;
    return {
      dataUrl,
      mimeType,
      width,
      height,
      byteLength: bytes.byteLength,
      capturedAt: DateTime.formatIso(yield* DateTime.now),
    };
  }).pipe(
    Effect.ensuring(
      Effect.promise(() => NodeFSP.rm(tempDir, { recursive: true, force: true }).catch(() => {})),
    ),
  );
});
