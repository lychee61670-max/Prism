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

function parseWindowsCaptureOutput(
  output: string,
): { mimeType: "image/png" | "image/jpeg"; width: number; height: number } | null {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const lastLine = lines.at(-1);
  if (!lastLine) return null;
  const match = /^(png|jpeg)\|(\d+)\|(\d+)$/.exec(lastLine);
  if (!match?.[1] || !match[2] || !match[3]) return null;
  const width = Number.parseInt(match[2], 10);
  const height = Number.parseInt(match[3], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return {
    mimeType: match[1] === "jpeg" ? "image/jpeg" : "image/png",
    width,
    height,
  };
}

const WINDOWS_CAPTURE_SCRIPT = [
  "param(",
  "  [Parameter(Mandatory = $true)][string]$RawPngPath,",
  "  [Parameter(Mandatory = $true)][string]$OptimizedJpgPath,",
  "  [Parameter(Mandatory = $true)][int]$MaxWidth,",
  "  [Parameter(Mandatory = $true)][int]$JpegThreshold,",
  "  [string]$DisplayIndex = ''",
  ")",
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -AssemblyName System.Windows.Forms, System.Drawing",
  "try {",
  "  Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class RelayDpiAware { [DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware(); }'",
  "  [void][RelayDpiAware]::SetProcessDPIAware()",
  "} catch {}",
  "$screens = [System.Windows.Forms.Screen]::AllScreens",
  "if (-not $screens -or $screens.Length -eq 0) {",
  "  throw 'No displays available on interactive desktop.'",
  "}",
  "if ($DisplayIndex -ne '') {",
  "  $idx = [int]$DisplayIndex",
  "  if ($idx -lt 1 -or $idx -gt $screens.Length) {",
  '    throw "Display $idx is out of range (1..$($screens.Length))."',
  "  }",
  "  $screen = $screens[$idx - 1]",
  "} else {",
  "  $screen = [System.Windows.Forms.Screen]::PrimaryScreen",
  "  if (-not $screen) { $screen = $screens[0] }",
  "}",
  "$bounds = $screen.Bounds",
  "$rawBmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)",
  "$outputBmp = $null",
  "try {",
  "  $gfx = [System.Drawing.Graphics]::FromImage($rawBmp)",
  "  try {",
  "    $gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)",
  "  } finally {",
  "    $gfx.Dispose()",
  "  }",
  "  $rawBmp.Save($RawPngPath, [System.Drawing.Imaging.ImageFormat]::Png)",
  "  $rawBytes = (Get-Item -LiteralPath $RawPngPath).Length",
  "  $outWidth = $bounds.Width",
  "  $outHeight = $bounds.Height",
  "  $needsResize = $bounds.Width -gt $MaxWidth",
  "  $needsJpeg = $needsResize -or ($rawBytes -gt $JpegThreshold)",
  "  if ($needsJpeg) {",
  "    $sourceBmp = $rawBmp",
  "    if ($needsResize) {",
  "      $outWidth = $MaxWidth",
  "      $outHeight = [Math]::Max(1, [int][Math]::Round($bounds.Height * ($MaxWidth / [double]$bounds.Width)))",
  "      $outputBmp = New-Object System.Drawing.Bitmap($outWidth, $outHeight)",
  "      $resizeGfx = [System.Drawing.Graphics]::FromImage($outputBmp)",
  "      try {",
  "        $resizeGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic",
  "        $resizeGfx.DrawImage($rawBmp, 0, 0, $outWidth, $outHeight)",
  "      } finally {",
  "        $resizeGfx.Dispose()",
  "      }",
  "      $sourceBmp = $outputBmp",
  "    }",
  "    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1",
  "    if ($codec) {",
  "      $encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)",
  "      $encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]85)",
  "      $sourceBmp.Save($OptimizedJpgPath, $codec, $encoderParams)",
  '      Write-Output "jpeg|$outWidth|$outHeight"',
  "      exit 0",
  "    }",
  "  }",
  '  Write-Output "png|$($bounds.Width)|$($bounds.Height)"',
  "} finally {",
  "  if ($outputBmp) { $outputBmp.Dispose() }",
  "  $rawBmp.Dispose()",
  "}",
].join("\r\n");

export const captureDesktopScreenshot = Effect.fn("DesktopScreenshot.capture")(function* (
  input: ServerCaptureDesktopScreenshotInput,
  exec: DesktopScreenshotExec = defaultExec,
): Effect.fn.Return<ServerCaptureDesktopScreenshotResult, ServerCaptureDesktopScreenshotError> {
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
      const scriptPath = NodePath.join(tempDir, "capture.ps1");
      yield* Effect.tryPromise({
        try: () => NodeFSP.writeFile(scriptPath, WINDOWS_CAPTURE_SCRIPT, "utf8"),
        catch: (cause) =>
          new ServerCaptureDesktopScreenshotError({
            failure: "capture_failed",
            detail: "Failed to write Windows desktop screenshot helper.",
            cause,
          }),
      });

      const psArgs = [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptPath,
        rawPngPath,
        optimizedJpgPath,
        String(maxWidth),
        String(PNG_TO_JPEG_BYTE_THRESHOLD),
        ...(input.display !== undefined ? [String(input.display)] : []),
      ];

      const psResult = yield* Effect.tryPromise({
        try: () => exec("powershell.exe", psArgs),
        catch: (cause) => {
          const message = cause instanceof Error ? cause.message : String(cause);
          if (isWindowsDesktopAccessError(message)) {
            return new ServerCaptureDesktopScreenshotError({
              failure: "permission_denied",
              cause,
            });
          }
          return new ServerCaptureDesktopScreenshotError({
            failure: "capture_failed",
            detail: message || "Windows desktop screenshot failed.",
            cause,
          });
        },
      });

      const parsed = parseWindowsCaptureOutput(psResult.stdout);
      if (!parsed) {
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
