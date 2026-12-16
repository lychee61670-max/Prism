// Native Windows Computer Use drives Windows PowerShell with a cached C# helper (user32 SendInput, GDI+).
// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";
import * as NodeUtil from "node:util";

import * as HostProcess from "@t3tools/shared/HostProcess";

import {
  type ComputerUseActionResult,
  type ComputerUseAppInput,
  type ComputerUseKeyboardInput,
  type ComputerUseMouseInput,
  type ComputerUseScreenInfoInput,
  type ComputerUseScreenInfoResult,
  type ComputerUseScreenshotInput,
  type ComputerUseScreenshotResult,
  ComputerUseToolError,
  type ComputerUseWaitInput,
} from "@t3tools/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import {
  COMMAND_TIMEOUT_MS,
  type ComputerUseServiceShape,
  DEFAULT_MAX_SCREENSHOT_DIMENSION,
  makeScreenshotScopes,
  mouseActionSummary,
  type ParsedKeyCombo,
  parseKeyCombo,
  parsePngDimensions,
} from "./ComputerUseService.ts";
import { WINDOWS_NATIVE_SOURCE, WINDOWS_SCRIPT_SOURCE } from "./WindowsComputerUseNative.ts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);

/** Win32 virtual-key codes (WinUser.h), using the same key names as macOS. */
const WINDOWS_VIRTUAL_KEYS: Readonly<Record<string, number>> = {
  ...Object.fromEntries(
    Array.from({ length: 26 }, (_, i) => [String.fromCharCode(97 + i), 0x41 + i]),
  ),
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), 0x30 + i])),
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, 0x70 + i])),
  return: 0x0d,
  enter: 0x0d,
  tab: 0x09,
  space: 0x20,
  backspace: 0x08,
  delete: 0x08,
  forwarddelete: 0x2e,
  insert: 0x2d,
  escape: 0x1b,
  esc: 0x1b,
  home: 0x24,
  end: 0x23,
  pageup: 0x21,
  pagedown: 0x22,
  left: 0x25,
  up: 0x26,
  right: 0x27,
  down: 0x28,
  ";": 0xba,
  "=": 0xbb,
  ",": 0xbc,
  "-": 0xbd,
  ".": 0xbe,
  "/": 0xbf,
  "`": 0xc0,
  "[": 0xdb,
  "\\": 0xdc,
  "]": 0xdd,
  "'": 0xde,
};

export function parseWindowsKeyCombo(combo: string): ParsedKeyCombo | null {
  return parseKeyCombo(combo, WINDOWS_VIRTUAL_KEYS);
}

const INPUT_BLOCKED_MESSAGE =
  "Windows did not accept the simulated input. The session may be locked or disconnected, or the target window runs as administrator (run Relay as administrator to control elevated apps).";

const SCREEN_CAPTURE_FAILED_MESSAGE =
  "Windows screen capture failed. Relay must run in an unlocked, interactive desktop session (not as a background service).";

const requireWindows = Effect.fn("WindowsComputerUseService.requireWindows")(function* () {
  const platform = yield* HostProcess.Platform;
  if (platform !== "win32") {
    return yield* new ComputerUseToolError({
      code: "unsupported_platform",
      message: "Windows Computer Use is only available on Windows.",
    });
  }
});

const powershellPath = () =>
  NodePath.join(
    NodeProcess.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );

const writeIfMissing = async (filePath: string, contents: string) => {
  try {
    await NodeFSP.access(filePath);
    return;
  } catch {
    // Not written yet.
  }
  const tmpPath = `${filePath}.${NodeCrypto.randomUUID()}.tmp`;
  await NodeFSP.writeFile(tmpPath, contents, "utf8");
  try {
    await NodeFSP.rename(tmpPath, filePath);
  } catch (cause) {
    await NodeFSP.rm(tmpPath, { force: true });
    try {
      await NodeFSP.access(filePath);
    } catch {
      throw cause;
    }
  }
};

let scriptPathPromise: Promise<string> | undefined;

/** Writes the helper script and C# source once per version into a content-addressed temp folder. */
const ensureScript = (): Promise<string> => {
  scriptPathPromise ??= (async () => {
    const version = NodeCrypto.createHash("sha256")
      .update(WINDOWS_NATIVE_SOURCE)
      .update(WINDOWS_SCRIPT_SOURCE)
      .digest("hex")
      .slice(0, 16);
    const dir = NodePath.join(NodeOS.tmpdir(), "relay-computer-use", version);
    await NodeFSP.mkdir(dir, { recursive: true });
    await writeIfMissing(NodePath.join(dir, "native.cs"), WINDOWS_NATIVE_SOURCE);
    const scriptPath = NodePath.join(dir, "computer-use.ps1");
    await writeIfMissing(scriptPath, WINDOWS_SCRIPT_SOURCE);
    return scriptPath;
  })().catch((cause: unknown) => {
    scriptPathPromise = undefined;
    throw cause;
  });
  return scriptPathPromise;
};

interface HelperResponse {
  readonly ok: boolean;
  readonly code?: "invalid_input" | "execution_failed";
  readonly message?: string;
}

// The first call compiles the C# helper, which takes a few seconds on a cold machine.
const HELPER_TIMEOUT_MS = COMMAND_TIMEOUT_MS * 2;

const encodeHelperPayload = (payload: Record<string, unknown>): string =>
  Buffer.from(JSON.stringify(payload), "utf8").toString("base64");

const decodeHelperOutput = (stdout: string): unknown => JSON.parse(stdout.trim());

const invokeHelper = <A extends object>(payload: Record<string, unknown>) =>
  Effect.tryPromise({
    try: async () => {
      const scriptPath = await ensureScript();
      const helper = execFileAsync(
        powershellPath(),
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
        { timeout: HELPER_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      );
      // stdin, not argv: long text payloads exceed the Windows command-line limit.
      // A write error (helper exited early) is reported through the exit result instead.
      helper.child.stdin?.on("error", () => {});
      helper.child.stdin?.end(encodeHelperPayload(payload));
      const { stdout } = await helper;
      return decodeHelperOutput(stdout) as A & HelperResponse;
    },
    catch: (cause) => {
      const stderr =
        typeof cause === "object" && cause !== null && "stderr" in cause
          ? String((cause as { stderr?: unknown }).stderr ?? "").trim()
          : "";
      const detail = stderr || (cause instanceof Error ? cause.message : String(cause));
      return new ComputerUseToolError({
        code: "execution_failed",
        message: `Windows Computer Use helper failed: ${detail}`,
      });
    },
  });

/** Runs a helper operation whose ok=false means the helper itself threw. */
const runHelper = <A extends object>(payload: Record<string, unknown>) =>
  invokeHelper<A>(payload).pipe(
    Effect.flatMap((result) =>
      result.ok
        ? Effect.succeed(result as A)
        : Effect.fail(
            new ComputerUseToolError({
              code: result.code ?? "execution_failed",
              message: result.message ?? "Windows Computer Use helper failed.",
            }),
          ),
    ),
  );

/** Runs an input operation; ok=false without an error code means Windows rejected SendInput. */
const runInput = (payload: Record<string, unknown>) =>
  invokeHelper<object>(payload).pipe(
    Effect.flatMap((result) =>
      result.ok
        ? Effect.void
        : Effect.fail(
            result.code === undefined
              ? new ComputerUseToolError({
                  code: "permission_denied",
                  message: INPUT_BLOCKED_MESSAGE,
                })
              : new ComputerUseToolError({
                  code: result.code,
                  message: `Windows Computer Use helper failed: ${result.message ?? "unknown error"}`,
                }),
          ),
    ),
  );

export const makeWindowsComputerUseService = (): ComputerUseServiceShape => {
  const screenshotScopes = makeScreenshotScopes();

  const getScreenInfo = Effect.fn("WindowsComputerUseService.screenInfo")(function* (
    input: ComputerUseScreenInfoInput,
  ) {
    yield* requireWindows();
    const info = yield* runHelper<ComputerUseScreenInfoResult>({
      op: "info",
      includeApps: input.includeApps !== false,
    });
    return {
      screenWidth: info.screenWidth,
      screenHeight: info.screenHeight,
      cursorX: info.cursorX,
      cursorY: info.cursorY,
      frontmostApp: info.frontmostApp ?? null,
      accessibilityTrusted: info.accessibilityTrusted,
      runningApps: info.runningApps ?? [],
    } satisfies ComputerUseScreenInfoResult;
  });

  const screenshot = Effect.fn("WindowsComputerUseService.screenshot")(function* (
    input: ComputerUseScreenshotInput,
    scopeKey = "default",
  ) {
    yield* requireWindows();
    const info = yield* getScreenInfo({ includeApps: false });
    const tmpFile = NodePath.join(NodeOS.tmpdir(), `prism-cu-${NodeCrypto.randomUUID()}.png`);
    const maxDimension = input.maxDimension ?? DEFAULT_MAX_SCREENSHOT_DIMENSION;

    return yield* Effect.acquireUseRelease(
      Effect.succeed(tmpFile),
      (filePath) =>
        Effect.gen(function* () {
          yield* runHelper<{ readonly imageWidth: number; readonly imageHeight: number }>({
            op: "screenshot",
            path: filePath,
            x: input.region ? Math.round(input.region.x) : 0,
            y: input.region ? Math.round(input.region.y) : 0,
            width: input.region ? Math.round(input.region.width) : 0,
            height: input.region ? Math.round(input.region.height) : 0,
            maxDimension,
          }).pipe(
            Effect.mapError(
              (err) =>
                new ComputerUseToolError({
                  code: "permission_denied",
                  message: `${SCREEN_CAPTURE_FAILED_MESSAGE} (${err.message})`,
                }),
            ),
          );

          const bytes = yield* Effect.tryPromise({
            try: () => NodeFSP.readFile(filePath),
            catch: () =>
              new ComputerUseToolError({
                code: "permission_denied",
                message: SCREEN_CAPTURE_FAILED_MESSAGE,
              }),
          });
          const dims = parsePngDimensions(bytes);
          if (dims.width === 0 || dims.height === 0) {
            return yield* new ComputerUseToolError({
              code: "permission_denied",
              message: SCREEN_CAPTURE_FAILED_MESSAGE,
            });
          }

          screenshotScopes.set(scopeKey, {
            screenWidth: info.screenWidth,
            screenHeight: info.screenHeight,
            imageWidth: dims.width,
            imageHeight: dims.height,
            region: input.region,
          });

          return {
            screenWidth: info.screenWidth,
            screenHeight: info.screenHeight,
            imageWidth: dims.width,
            imageHeight: dims.height,
            frontmostApp: info.frontmostApp,
            accessibilityTrusted: info.accessibilityTrusted,
            screenshot: {
              mimeType: "image/png" as const,
              data: Buffer.from(bytes).toString("base64"),
              width: dims.width,
              height: dims.height,
            },
          } satisfies ComputerUseScreenshotResult;
        }),
      (filePath) => Effect.promise(() => NodeFSP.rm(filePath, { force: true })).pipe(Effect.ignore),
    );
  });

  const mouse = Effect.fn("WindowsComputerUseService.mouse")(function* (
    input: ComputerUseMouseInput,
    scopeKey = "default",
  ) {
    yield* requireWindows();
    const info = yield* getScreenInfo({ includeApps: false });

    if (input.action !== "scroll" && (input.x === undefined || input.y === undefined)) {
      return yield* new ComputerUseToolError({
        code: "invalid_input",
        message: `Mouse action '${input.action}' requires both x and y coordinates.`,
      });
    }

    if (input.action === "drag" && (input.toX === undefined || input.toY === undefined)) {
      return yield* new ComputerUseToolError({
        code: "invalid_input",
        message: "Mouse action 'drag' requires x, y, toX, and toY coordinates.",
      });
    }

    const start = screenshotScopes.resolveCoords(
      input.x,
      input.y,
      input.fromScreenshot,
      info,
      scopeKey,
    );
    const end =
      input.action === "drag"
        ? screenshotScopes.resolveCoords(input.toX, input.toY, input.fromScreenshot, info, scopeKey)
        : start;

    yield* runInput({
      op: "mouse",
      action: input.action,
      x: start.x,
      y: start.y,
      toX: end.x,
      toY: end.y,
      deltaX: input.deltaX ?? 0,
      deltaY: input.deltaY ?? 0,
      modifiers: input.modifiers ?? [],
      moveBeforeScroll: input.x !== undefined && input.y !== undefined,
    });

    return {
      ok: true as const,
      summary: mouseActionSummary(input, start, end),
      x: end.x,
      y: end.y,
    } satisfies ComputerUseActionResult;
  });

  const keyboard = Effect.fn("WindowsComputerUseService.keyboard")(function* (
    input: ComputerUseKeyboardInput,
  ) {
    yield* requireWindows();

    if (input.action === "press") {
      if (!input.key) {
        return yield* new ComputerUseToolError({
          code: "invalid_input",
          message: "Keyboard action 'press' requires 'key' (e.g. 'return', 'ctrl+c').",
        });
      }
      const parsed = parseWindowsKeyCombo(input.key);
      if (parsed === null) {
        return yield* new ComputerUseToolError({
          code: "invalid_input",
          message: `Unsupported key or shortcut '${input.key}'.`,
        });
      }
      yield* runInput({ op: "key", vk: parsed.keyCode, modifiers: parsed.modifiers });
      return {
        ok: true as const,
        summary: `Pressed '${input.key}'.`,
      } satisfies ComputerUseActionResult;
    }

    if (input.text === undefined) {
      return yield* new ComputerUseToolError({
        code: "invalid_input",
        message: "Keyboard action 'type' requires 'text'.",
      });
    }

    // Unicode key events type CJK / emoji / multi-line text directly and leave the clipboard alone.
    yield* runInput({ op: "type", text: input.text });
    return {
      ok: true as const,
      summary: `Typed ${input.text.length} character(s).`,
    } satisfies ComputerUseActionResult;
  });

  const app = Effect.fn("WindowsComputerUseService.app")(function* (input: ComputerUseAppInput) {
    yield* requireWindows();
    if (input.action === "activate") {
      if (!input.appName) {
        return yield* new ComputerUseToolError({
          code: "invalid_input",
          message: "App action 'activate' requires 'appName'.",
        });
      }
      const result = yield* runHelper<{ readonly launched: boolean }>({
        op: "activate",
        appName: input.appName,
      });
      return {
        ok: true as const,
        summary: result.launched
          ? `Launched app '${input.appName}'.`
          : `Activated app '${input.appName}'.`,
      } satisfies ComputerUseActionResult;
    }

    if (!input.url) {
      return yield* new ComputerUseToolError({
        code: "invalid_input",
        message: "App action 'open_url' requires 'url'.",
      });
    }
    yield* runHelper<object>({ op: "open", url: input.url });
    return {
      ok: true as const,
      summary: `Opened '${input.url}'.`,
    } satisfies ComputerUseActionResult;
  });

  const wait = Effect.fn("WindowsComputerUseService.wait")(function* (input: ComputerUseWaitInput) {
    yield* Effect.sleep(Duration.millis(Math.round(input.seconds * 1000)));
    return {
      ok: true as const,
      summary: `Waited ${input.seconds}s.`,
    } satisfies ComputerUseActionResult;
  });

  return {
    screenshot,
    mouse,
    keyboard,
    screenInfo: getScreenInfo,
    app,
    wait,
  };
};
