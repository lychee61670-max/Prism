import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export class ComputerUseToolError extends Schema.TaggedError<ComputerUseToolError>()(
  "ComputerUseToolError",
  {
    code: Schema.Literals([
      "disabled",
      "unsupported_platform",
      "permission_denied",
      "invalid_input",
      "execution_failed",
    ]),
    message: Schema.String,
  },
) {}

export const ComputerUseScreenshotInput = Schema.Struct({
  region: Schema.optional(
    Schema.Struct({
      x: Schema.Number.annotate({ description: "Left coordinate in logical screen points." }),
      y: Schema.Number.annotate({ description: "Top coordinate in logical screen points." }),
      width: Schema.Number.check(Schema.isGreaterThan(0)).annotate({
        description: "Region width in logical screen points.",
      }),
      height: Schema.Number.check(Schema.isGreaterThan(0)).annotate({
        description: "Region height in logical screen points.",
      }),
    }).annotate({
      description:
        "Optional region instead of the full screen. On Windows the origin is the top left of the virtual desktop spanning all displays.",
    }),
  ),
  maxDimension: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 320, maximum: 2560 })).annotate({
      description:
        "Maximum width or height in pixels for the returned PNG (default 1280). Keeps images compact for local vision models.",
    }),
  ),
});
export type ComputerUseScreenshotInput = typeof ComputerUseScreenshotInput.Type;

export const ComputerUseScreenshotResult = Schema.Struct({
  screenWidth: Schema.Int,
  screenHeight: Schema.Int,
  imageWidth: Schema.Int,
  imageHeight: Schema.Int,
  frontmostApp: Schema.NullOr(Schema.String),
  accessibilityTrusted: Schema.Boolean,
  screenshot: Schema.Struct({
    mimeType: Schema.Literal("image/png"),
    data: Schema.String,
    width: Schema.Int,
    height: Schema.Int,
  }),
});
export type ComputerUseScreenshotResult = typeof ComputerUseScreenshotResult.Type;

export const ComputerUseMouseAction = Schema.Literals([
  "move",
  "click",
  "double_click",
  "right_click",
  "drag",
  "scroll",
]);
export type ComputerUseMouseAction = typeof ComputerUseMouseAction.Type;

export const ComputerUseModifier = Schema.Literals(["cmd", "shift", "alt", "ctrl"]);
export type ComputerUseModifier = typeof ComputerUseModifier.Type;

export const ComputerUseMouseInput = Schema.Struct({
  action: ComputerUseMouseAction.annotate({
    description: "Mouse action to perform on the desktop.",
  }),
  x: Schema.optional(
    Schema.Number.annotate({
      description:
        "Target X coordinate in logical screen points (0..screenWidth), or image pixels when fromScreenshot is true.",
    }),
  ),
  y: Schema.optional(
    Schema.Number.annotate({
      description:
        "Target Y coordinate in logical screen points (0..screenHeight), or image pixels when fromScreenshot is true.",
    }),
  ),
  toX: Schema.optional(
    Schema.Number.annotate({
      description: "Destination X coordinate for drag.",
    }),
  ),
  toY: Schema.optional(
    Schema.Number.annotate({
      description: "Destination Y coordinate for drag.",
    }),
  ),
  deltaX: Schema.optional(
    Schema.Int.annotate({
      description: "Horizontal scroll delta in lines (positive = right, negative = left).",
    }),
  ),
  deltaY: Schema.optional(
    Schema.Int.annotate({
      description: "Vertical scroll delta in lines (positive = up, negative = down).",
    }),
  ),
  modifiers: Schema.optional(
    Schema.Array(ComputerUseModifier).annotate({
      description: "Optional modifier keys held during the mouse action.",
    }),
  ),
  fromScreenshot: Schema.optional(
    Schema.Boolean.annotate({
      description:
        "When true, x/y/toX/toY are interpreted in pixels of the most recent computer_screenshot and scaled to logical screen points.",
    }),
  ),
});
export type ComputerUseMouseInput = typeof ComputerUseMouseInput.Type;

export const ComputerUseKeyboardInput = Schema.Struct({
  action: Schema.Literals(["type", "press"]).annotate({
    description:
      "'type' enters arbitrary text (including Unicode/Chinese); 'press' sends a key or shortcut like 'return', 'tab', 'escape', 'cmd+c', 'cmd+space'.",
  }),
  text: Schema.optional(
    Schema.String.annotate({
      description: "Text to type when action is 'type'.",
    }),
  ),
  key: Schema.optional(
    TrimmedNonEmptyString.annotate({
      description:
        "Key or shortcut when action is 'press', e.g. 'return', 'escape', 'tab', 'backspace', 'up', 'down', 'left', 'right', 'space', 'cmd+c', 'cmd+shift+4'.",
    }),
  ),
});
export type ComputerUseKeyboardInput = typeof ComputerUseKeyboardInput.Type;

export const ComputerUseActionResult = Schema.Struct({
  ok: Schema.Literal(true),
  summary: Schema.String,
  x: Schema.optional(Schema.Number),
  y: Schema.optional(Schema.Number),
});
export type ComputerUseActionResult = typeof ComputerUseActionResult.Type;

export const ComputerUseScreenInfoInput = Schema.Struct({
  includeApps: Schema.optional(
    Schema.Boolean.annotate({
      description: "Include the list of running regular GUI apps. Default true.",
    }),
  ),
});
export type ComputerUseScreenInfoInput = typeof ComputerUseScreenInfoInput.Type;

export const ComputerUseScreenInfoResult = Schema.Struct({
  screenWidth: Schema.Int,
  screenHeight: Schema.Int,
  cursorX: Schema.Number,
  cursorY: Schema.Number,
  frontmostApp: Schema.NullOr(Schema.String),
  accessibilityTrusted: Schema.Boolean,
  runningApps: Schema.Array(Schema.String),
});
export type ComputerUseScreenInfoResult = typeof ComputerUseScreenInfoResult.Type;

export const ComputerUseAppInput = Schema.Struct({
  action: Schema.Literals(["activate", "open_url"]).annotate({
    description:
      "'activate' brings an app to the foreground (launching if needed); 'open_url' opens an HTTP or HTTPS URL.",
  }),
  appName: Schema.optional(
    TrimmedNonEmptyString.annotate({
      description: "App name for 'activate', e.g. 'Safari' on macOS or 'notepad' on Windows.",
    }),
  ),
  url: Schema.optional(
    TrimmedNonEmptyString.annotate({
      description: "Absolute HTTP or HTTPS URL for 'open_url'.",
    }),
  ),
});
export type ComputerUseAppInput = typeof ComputerUseAppInput.Type;

export const ComputerUseWaitInput = Schema.Struct({
  seconds: Schema.Number.check(Schema.isBetween({ minimum: 0.1, maximum: 10 })).annotate({
    description: "Seconds to wait (0.1 to 10) for UI updates or animations to settle.",
  }),
});
export type ComputerUseWaitInput = typeof ComputerUseWaitInput.Type;

/**
 * Whether a host has a native Computer Use implementation. Accepts a Node
 * `process.platform` value or an execution environment OS name.
 */
export const isComputerUsePlatform = (platform: string | null | undefined): boolean =>
  platform === "darwin" || platform === "win32" || platform === "windows";
