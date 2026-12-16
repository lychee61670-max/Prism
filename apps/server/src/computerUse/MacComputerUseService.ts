// Native macOS Computer Use invokes OS binaries (screencapture, sips, osascript, pbcopy/pbpaste).
// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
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
import * as Semaphore from "effect/Semaphore";

import {
  COMMAND_TIMEOUT_MS,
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

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);

/** macOS virtual keycodes (Carbon HIToolbox Events.h) for ANSI keyboard layout. */
const MAC_KEYCODES: Readonly<Record<string, number>> = {
  a: 0,
  s: 1,
  d: 2,
  f: 3,
  h: 4,
  g: 5,
  z: 6,
  x: 7,
  c: 8,
  v: 9,
  b: 11,
  q: 12,
  w: 13,
  e: 14,
  r: 15,
  y: 16,
  t: 17,
  "1": 18,
  "2": 19,
  "3": 20,
  "4": 21,
  "6": 22,
  "5": 23,
  "=": 24,
  "9": 25,
  "7": 26,
  "-": 27,
  "8": 28,
  "0": 29,
  "]": 30,
  o: 31,
  u: 32,
  "[": 33,
  i: 34,
  p: 35,
  return: 36,
  enter: 36,
  l: 37,
  j: 38,
  "'": 39,
  k: 40,
  ";": 41,
  "\\": 42,
  ",": 43,
  "/": 44,
  n: 45,
  m: 46,
  ".": 47,
  tab: 48,
  space: 49,
  "`": 50,
  backspace: 51,
  delete: 51,
  escape: 53,
  esc: 53,
  f1: 122,
  f2: 120,
  f3: 99,
  f4: 118,
  f5: 96,
  f6: 97,
  f7: 98,
  f8: 100,
  f9: 101,
  f10: 109,
  f11: 103,
  f12: 111,
  home: 115,
  pageup: 116,
  forwarddelete: 117,
  end: 119,
  pagedown: 121,
  left: 123,
  right: 124,
  down: 125,
  up: 126,
};

export function parseMacKeyCombo(combo: string): ParsedKeyCombo | null {
  return parseKeyCombo(combo, MAC_KEYCODES);
}

const requireDarwin = Effect.fn("ComputerUseService.requireDarwin")(function* () {
  const platform = yield* HostProcess.Platform;
  if (platform !== "darwin") {
    return yield* new ComputerUseToolError({
      code: "unsupported_platform",
      message: "Computer Use is currently supported on macOS and Windows only.",
    });
  }
});

function runCommand(
  command: string,
  args: ReadonlyArray<string>,
  timeoutMs = COMMAND_TIMEOUT_MS,
): Effect.Effect<{ readonly stdout: string; readonly stderr: string }, ComputerUseToolError> {
  return Effect.tryPromise({
    try: () =>
      execFileAsync(command, [...args], { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }),
    catch: (cause) => {
      const stderr =
        typeof cause === "object" && cause !== null && "stderr" in cause
          ? String((cause as { readonly stderr?: unknown }).stderr ?? "").trim()
          : "";
      const detail = stderr || (cause instanceof Error ? cause.message : String(cause));
      return new ComputerUseToolError({
        code: "execution_failed",
        message: `Command '${command}' failed: ${detail}`,
      });
    },
  });
}

function runJxa<T>(script: string, payload?: unknown): Effect.Effect<T, ComputerUseToolError> {
  const fullScript =
    payload === undefined ? script : `const INPUT = ${JSON.stringify(payload)};\n${script}`;
  return runCommand("/usr/bin/osascript", ["-l", "JavaScript", "-e", fullScript]).pipe(
    Effect.flatMap(({ stdout }) =>
      Effect.try({
        // @effect-diagnostics globalJsonInEffect:off
        try: () => JSON.parse(stdout.trim()) as T,
        catch: (cause) =>
          new ComputerUseToolError({
            code: "execution_failed",
            message: `Failed to parse macOS automation response: ${cause instanceof Error ? cause.message : String(cause)}`,
          }),
      }),
    ),
  );
}

const JXA_SCREEN_INFO = `
ObjC.import("CoreGraphics");
ObjC.import("AppKit");
const bounds = $.CGDisplayBounds($.CGMainDisplayID());
const loc = $.NSEvent.mouseLocation;
const ws = $.NSWorkspace.sharedWorkspace;
const front = ws.frontmostApplication;
const runningApps = INPUT.includeApps
  ? ObjC.unwrap(ws.runningApplications)
      .filter((a) => a.activationPolicy === $.NSApplicationActivationPolicyRegular)
      .map((a) => ObjC.unwrap(a.localizedName))
      .filter(Boolean)
  : [];
JSON.stringify({
  screenWidth: Math.round(bounds.size.width),
  screenHeight: Math.round(bounds.size.height),
  cursorX: Math.round(loc.x),
  cursorY: Math.round(bounds.size.height - loc.y),
  frontmostApp: front ? ObjC.unwrap(front.localizedName) : null,
  accessibilityTrusted: Boolean($.AXIsProcessTrusted()),
  runningApps: Array.from(new Set(runningApps)),
});
`;

const JXA_MODIFIER_FLAGS = `
function modifierMask(mods) {
  let mask = 0;
  for (const m of mods || []) {
    if (m === "cmd") mask |= $.kCGEventFlagMaskCommand;
    else if (m === "shift") mask |= $.kCGEventFlagMaskShift;
    else if (m === "alt") mask |= $.kCGEventFlagMaskAlternate;
    else if (m === "ctrl") mask |= $.kCGEventFlagMaskControl;
  }
  return mask;
}
`;

const JXA_MOUSE_ACTION = `
ObjC.import("CoreGraphics");
ObjC.import("AppKit");
${JXA_MODIFIER_FLAGS}
if (!$.AXIsProcessTrusted()) {
  JSON.stringify({ ok: false, error: "accessibility_denied" });
} else {
  const mask = modifierMask(INPUT.modifiers);
  const post = (ev) => {
    if (mask) $.CGEventSetFlags(ev, mask);
    $.CGEventPost($.kCGHIDEventTap, ev);
  };
  const pt = $.CGPointMake(INPUT.x, INPUT.y);
  if (INPUT.action === "move") {
    post($.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, pt, $.kCGMouseButtonLeft));
  } else if (INPUT.action === "click") {
    post($.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDown, pt, $.kCGMouseButtonLeft));
    delay(0.02);
    post($.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseUp, pt, $.kCGMouseButtonLeft));
  } else if (INPUT.action === "double_click") {
    for (let clickState = 1; clickState <= 2; clickState++) {
      const down = $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDown, pt, $.kCGMouseButtonLeft);
      $.CGEventSetIntegerValueField(down, $.kCGMouseEventClickState, clickState);
      post(down);
      delay(0.015);
      const up = $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseUp, pt, $.kCGMouseButtonLeft);
      $.CGEventSetIntegerValueField(up, $.kCGMouseEventClickState, clickState);
      post(up);
      delay(0.02);
    }
  } else if (INPUT.action === "right_click") {
    post($.CGEventCreateMouseEvent(null, $.kCGEventRightMouseDown, pt, $.kCGMouseButtonRight));
    delay(0.02);
    post($.CGEventCreateMouseEvent(null, $.kCGEventRightMouseUp, pt, $.kCGMouseButtonRight));
  } else if (INPUT.action === "drag") {
    const endPt = $.CGPointMake(INPUT.toX, INPUT.toY);
    post($.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDown, pt, $.kCGMouseButtonLeft));
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      delay(0.015);
      const ix = INPUT.x + ((INPUT.toX - INPUT.x) * i) / steps;
      const iy = INPUT.y + ((INPUT.toY - INPUT.y) * i) / steps;
      post($.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDragged, $.CGPointMake(ix, iy), $.kCGMouseButtonLeft));
    }
    delay(0.02);
    post($.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseUp, endPt, $.kCGMouseButtonLeft));
  } else if (INPUT.action === "scroll") {
    if (INPUT.moveBeforeScroll) {
      post($.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, pt, $.kCGMouseButtonLeft));
      delay(0.01);
    }
    const ev = $.CGEventCreateScrollWheelEvent2(
      null,
      $.kCGScrollEventUnitLine,
      2,
      INPUT.deltaY || 0,
      INPUT.deltaX || 0,
      0
    );
    post(ev);
  }
  JSON.stringify({ ok: true });
}
`;

const JXA_KEY_PRESS = `
ObjC.import("CoreGraphics");
${JXA_MODIFIER_FLAGS}
if (!$.AXIsProcessTrusted()) {
  JSON.stringify({ ok: false, error: "accessibility_denied" });
} else {
  const mask = modifierMask(INPUT.modifiers);
  const down = $.CGEventCreateKeyboardEvent(null, INPUT.keyCode, true);
  if (mask) $.CGEventSetFlags(down, mask);
  $.CGEventPost($.kCGHIDEventTap, down);
  delay(0.02);
  const up = $.CGEventCreateKeyboardEvent(null, INPUT.keyCode, false);
  if (mask) $.CGEventSetFlags(up, mask);
  $.CGEventPost($.kCGHIDEventTap, up);
  JSON.stringify({ ok: true });
}
`;

export const JXA_TYPE_TEXT = `
ObjC.import("AppKit");
ObjC.import("CoreGraphics");
function pasteText() {
  if (!$.AXIsProcessTrusted()) return { ok: false, error: "accessibility_denied" };
  if (!INPUT.text) return { ok: true };
  const pb = $.NSPasteboard.generalPasteboard;
  const originalChange = Number(pb.changeCount);
  const savedItems = $.NSMutableArray.array;
  const existing = pb.pasteboardItems;
  if (existing) {
    const itemCount = existing.count;
    for (let i = 0; i < itemCount; i++) {
      const item = existing.objectAtIndex(i);
      const types = item.types;
      const savedItem = $.NSPasteboardItem.alloc.init;
      const typeCount = types ? types.count : 0;
      for (let j = 0; j < typeCount; j++) {
        const typeName = types.objectAtIndex(j);
        const data = item.dataForType(typeName);
        if (!data || !savedItem.setDataForType($.NSData.dataWithData(data), typeName)) {
          return { ok: false, error: "clipboard_snapshot_failed" };
        }
      }
      if (typeCount > 0) savedItems.addObject(savedItem);
    }
  }

  let provided = false;
  ObjC.registerSubclass({
    name: "RelayPasteDataProvider",
    superclass: "NSObject",
    protocols: ["NSPasteboardItemDataProvider"],
    methods: {
      "pasteboard:item:provideDataForType:": {
        types: ["void", ["id", "id", "id"]],
        implementation: function (pasteboard, item, type) {
          provided = Boolean(item.setStringForType(INPUT.text, type));
        },
      },
    },
  });
  const provider = $.RelayPasteDataProvider.alloc.init;
  const item = $.NSPasteboardItem.alloc.init;
  const ownerType = "ai.relay.computer-use.paste-owner";
  const owner = ObjC.unwrap($.NSUUID.UUID.UUIDString);
  if (!item.setStringForType(owner, ownerType) ||
      !item.setDataProviderForTypes(provider, $.NSArray.arrayWithObject($.NSPasteboardTypeString))) {
    return { ok: false, error: "clipboard_write_failed" };
  }
  if (Number(pb.changeCount) !== originalChange) {
    return { ok: false, error: "clipboard_changed" };
  }
  let ownedChange = Number(pb.clearContents);
  let published = false;
  const stillOwnsClipboard = () =>
    (!published || ObjC.unwrap(pb.stringForType(ownerType)) === owner) &&
    Number(pb.changeCount) === ownedChange;
  try {
    if (!pb.writeObjects($.NSArray.arrayWithObject(item))) {
      return { ok: false, error: "clipboard_write_failed" };
    }
    published = true;
    ownedChange = Number(pb.changeCount);
    if (!stillOwnsClipboard()) return { ok: false, error: "clipboard_changed" };
    const down = $.CGEventCreateKeyboardEvent(null, INPUT.keyCode, true);
    $.CGEventSetFlags(down, $.kCGEventFlagMaskCommand);
    $.CGEventPost($.kCGHIDEventTap, down);
    const up = $.CGEventCreateKeyboardEvent(null, INPUT.keyCode, false);
    $.CGEventSetFlags(up, $.kCGEventFlagMaskCommand);
    $.CGEventPost($.kCGHIDEventTap, up);
    const deadline = $.NSDate.dateWithTimeIntervalSinceNow(2);
    while (!provided && Number(pb.changeCount) === ownedChange && deadline.timeIntervalSinceNow > 0) {
      $.NSRunLoop.currentRunLoop.runModeBeforeDate($.NSDefaultRunLoopMode, deadline);
    }
    return provided ? { ok: true } : { ok: false, error: "paste_not_confirmed" };
  } finally {
    if (stillOwnsClipboard()) {
      pb.clearContents;
      if (savedItems.count > 0 && !pb.writeObjects(savedItems)) {
        throw new Error("Could not restore the previous clipboard contents.");
      }
    }
  }
}
JSON.stringify(pasteText());
`;

const ACCESSIBILITY_DENIED_MESSAGE =
  "macOS Accessibility permission is required to control mouse and keyboard. Grant permission to Relay (or your terminal) in System Settings -> Privacy & Security -> Accessibility.";

const SCREEN_RECORDING_DENIED_MESSAGE =
  "macOS Screen Recording permission is required to capture screenshots. Grant permission to Relay (or your terminal) in System Settings -> Privacy & Security -> Screen Recording.";

export const makeMacComputerUseService = (): ComputerUseServiceShape => {
  const pasteLock = Semaphore.makeUnsafe(1);
  const screenshotScopes = makeScreenshotScopes();

  const getScreenInfo = Effect.fn("ComputerUseService.screenInfo")(function* (
    input: ComputerUseScreenInfoInput,
  ) {
    yield* requireDarwin();
    return yield* runJxa<ComputerUseScreenInfoResult>(JXA_SCREEN_INFO, {
      includeApps: input.includeApps !== false,
    });
  });

  const screenshot = Effect.fn("ComputerUseService.screenshot")(function* (
    input: ComputerUseScreenshotInput,
    scopeKey = "default",
  ) {
    yield* requireDarwin();
    const info = yield* getScreenInfo({ includeApps: false });
    const tmpFile = NodePath.join(NodeOS.tmpdir(), `relay-cu-${NodeCrypto.randomUUID()}.png`);
    const maxDimension = input.maxDimension ?? DEFAULT_MAX_SCREENSHOT_DIMENSION;

    return yield* Effect.acquireUseRelease(
      Effect.succeed(tmpFile),
      (filePath) =>
        Effect.gen(function* () {
          const args = ["-x", "-t", "png"];
          if (input.region) {
            const { x, y, width, height } = input.region;
            args.push(
              "-R",
              `${Math.round(x)},${Math.round(y)},${Math.round(width)},${Math.round(height)}`,
            );
          }
          args.push(filePath);

          yield* runCommand("/usr/sbin/screencapture", args).pipe(
            Effect.mapError(
              (err) =>
                new ComputerUseToolError({
                  code: "permission_denied",
                  message: `${SCREEN_RECORDING_DENIED_MESSAGE} (${err.message})`,
                }),
            ),
          );

          let bytes = yield* Effect.tryPromise({
            try: () => NodeFSP.readFile(filePath),
            catch: () =>
              new ComputerUseToolError({
                code: "permission_denied",
                message: SCREEN_RECORDING_DENIED_MESSAGE,
              }),
          });
          let dims = parsePngDimensions(bytes);
          if (dims.width === 0 || dims.height === 0) {
            return yield* new ComputerUseToolError({
              code: "permission_denied",
              message: SCREEN_RECORDING_DENIED_MESSAGE,
            });
          }

          if (Math.max(dims.width, dims.height) > maxDimension) {
            yield* runCommand("/usr/bin/sips", ["-Z", String(maxDimension), filePath]);
            bytes = yield* Effect.tryPromise({
              try: () => NodeFSP.readFile(filePath),
              catch: (cause) =>
                new ComputerUseToolError({
                  code: "execution_failed",
                  message: `Failed to read resized screenshot: ${cause instanceof Error ? cause.message : String(cause)}`,
                }),
            });
            dims = parsePngDimensions(bytes);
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

  const resolveCoords = screenshotScopes.resolveCoords;

  const mouse = Effect.fn("ComputerUseService.mouse")(function* (
    input: ComputerUseMouseInput,
    scopeKey = "default",
  ) {
    yield* requireDarwin();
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

    const start = resolveCoords(input.x, input.y, input.fromScreenshot, info, scopeKey);
    const end =
      input.action === "drag"
        ? resolveCoords(input.toX, input.toY, input.fromScreenshot, info, scopeKey)
        : start;

    const result = yield* runJxa<{ readonly ok: boolean; readonly error?: string }>(
      JXA_MOUSE_ACTION,
      {
        action: input.action,
        x: start.x,
        y: start.y,
        toX: end.x,
        toY: end.y,
        deltaX: input.deltaX ?? 0,
        deltaY: input.deltaY ?? 0,
        modifiers: input.modifiers ?? [],
        moveBeforeScroll: input.x !== undefined && input.y !== undefined,
      },
    );

    if (!result.ok) {
      return yield* new ComputerUseToolError({
        code: "permission_denied",
        message: ACCESSIBILITY_DENIED_MESSAGE,
      });
    }

    return {
      ok: true as const,
      summary: mouseActionSummary(input, start, end),
      x: end.x,
      y: end.y,
    } satisfies ComputerUseActionResult;
  });

  const pressKey = (combo: ParsedKeyCombo) =>
    runJxa<{ readonly ok: boolean; readonly error?: string }>(JXA_KEY_PRESS, {
      keyCode: combo.keyCode,
      modifiers: combo.modifiers,
    }).pipe(
      Effect.flatMap((result) =>
        result.ok
          ? Effect.void
          : Effect.fail(
              new ComputerUseToolError({
                code: "permission_denied",
                message: ACCESSIBILITY_DENIED_MESSAGE,
              }),
            ),
      ),
    );

  const keyboard = Effect.fn("ComputerUseService.keyboard")(function* (
    input: ComputerUseKeyboardInput,
  ) {
    yield* requireDarwin();

    if (input.action === "press") {
      if (!input.key) {
        return yield* new ComputerUseToolError({
          code: "invalid_input",
          message: "Keyboard action 'press' requires 'key' (e.g. 'return', 'cmd+c').",
        });
      }
      const parsed = parseMacKeyCombo(input.key);
      if (parsed === null) {
        return yield* new ComputerUseToolError({
          code: "invalid_input",
          message: `Unsupported key or shortcut '${input.key}'.`,
        });
      }
      yield* pressKey(parsed);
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

    // Paste via NSPasteboard preserving all original pasteboard items/types (files, images, rich text)
    // so Unicode / CJK / multi-line text works reliably without losing non-text clipboard contents.
    const result = yield* pasteLock.withPermit(
      runJxa<{ readonly ok: boolean; readonly error?: string }>(JXA_TYPE_TEXT, {
        text: input.text,
        keyCode: MAC_KEYCODES.v!,
      }).pipe(Effect.uninterruptible),
    );
    if (!result.ok) {
      const denied = result.error === "accessibility_denied";
      return yield* new ComputerUseToolError({
        code: denied ? "permission_denied" : "execution_failed",
        message: denied
          ? ACCESSIBILITY_DENIED_MESSAGE
          : `macOS paste could not be completed (${result.error ?? "unknown error"}).`,
      });
    }

    return {
      ok: true as const,
      summary: `Typed ${input.text.length} character(s).`,
    } satisfies ComputerUseActionResult;
  });

  const app = Effect.fn("ComputerUseService.app")(function* (input: ComputerUseAppInput) {
    yield* requireDarwin();
    if (input.action === "activate") {
      const name = validateAppName(input.appName);
      if (typeof name !== "string") return yield* name;
      yield* runCommand("/usr/bin/open", ["-a", name]);
      return {
        ok: true as const,
        summary: `Activated app '${input.appName}'.`,
      } satisfies ComputerUseActionResult;
    }

    const url = validateOpenUrl(input.url);
    if (typeof url !== "string") return yield* url;
    yield* runCommand("/usr/bin/open", ["--", url]);
    return {
      ok: true as const,
      summary: `Opened '${input.url}'.`,
    } satisfies ComputerUseActionResult;
  });

  const wait = Effect.fn("ComputerUseService.wait")(function* (input: ComputerUseWaitInput) {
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
