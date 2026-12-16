// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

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
  type ComputerUseServiceShape,
  DEFAULT_MAX_SCREENSHOT_DIMENSION,
  makeScreenshotScopes,
  mouseActionSummary,
  type ParsedKeyCombo,
  parseKeyCombo,
  parsePngDimensions,
  validateAppName,
  validateOpenUrl,
} from "./ComputerUseService.ts";
import type { WindowsDesktopResponse, WindowsDesktopShell } from "./WindowsDesktopShell.ts";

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
  delete: 0x2e,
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

export const makeWindowsComputerUseService = (
  shell: WindowsDesktopShell["Service"],
): ComputerUseServiceShape => {
  const invokeHelper = <A extends object>(payload: Record<string, unknown>) =>
    Effect.tryPromise({
      try: async () => (await shell.request(payload)) as A & WindowsDesktopResponse,
      catch: (cause) =>
        new ComputerUseToolError({
          code: "execution_failed",
          message: `Windows Computer Use helper failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        }),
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
    const maxDimension = input.maxDimension ?? DEFAULT_MAX_SCREENSHOT_DIMENSION;

    return yield* Effect.acquireUseRelease(
      Effect.tryPromise({
        try: () => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "relay-computer-capture-")),
        catch: () =>
          new ComputerUseToolError({
            code: "permission_denied",
            message: SCREEN_CAPTURE_FAILED_MESSAGE,
          }),
      }),
      (dir) =>
        Effect.gen(function* () {
          const filePath = NodePath.join(dir, "capture.png");
          const region = input.region && {
            x: Math.round(input.region.x),
            y: Math.round(input.region.y),
            width: Math.max(1, Math.round(input.region.width)),
            height: Math.max(1, Math.round(input.region.height)),
          };
          yield* runHelper<{ readonly imageWidth: number; readonly imageHeight: number }>({
            op: "screenshot",
            path: filePath,
            ...region,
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
            region,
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
      (dir) =>
        Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => {})),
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
      const name = validateAppName(input.appName);
      if (typeof name !== "string") return yield* name;
      const result = yield* runHelper<{ readonly launched: boolean }>({
        op: "activate",
        appName: name,
      });
      return {
        ok: true as const,
        summary: result.launched
          ? `Launched app '${input.appName}'.`
          : `Activated app '${input.appName}'.`,
      } satisfies ComputerUseActionResult;
    }

    const url = validateOpenUrl(input.url);
    if (typeof url !== "string") return yield* url;
    yield* runHelper<object>({ op: "open", url });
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
