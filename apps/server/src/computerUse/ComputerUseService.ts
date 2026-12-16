import {
  type ComputerUseActionResult,
  type ComputerUseAppInput,
  type ComputerUseKeyboardInput,
  type ComputerUseModifier,
  type ComputerUseMouseInput,
  type ComputerUseScreenInfoInput,
  type ComputerUseScreenInfoResult,
  type ComputerUseScreenshotInput,
  type ComputerUseScreenshotResult,
  ComputerUseToolError,
  type ComputerUseWaitInput,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";

export interface LastScreenshotBounds {
  readonly screenWidth: number;
  readonly screenHeight: number;
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly region?:
    | {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      }
    | undefined;
}

export interface ComputerUseServiceShape {
  readonly screenshot: (
    input: ComputerUseScreenshotInput,
    scopeKey?: string,
  ) => Effect.Effect<ComputerUseScreenshotResult, ComputerUseToolError>;
  readonly mouse: (
    input: ComputerUseMouseInput,
    scopeKey?: string,
  ) => Effect.Effect<ComputerUseActionResult, ComputerUseToolError>;
  readonly keyboard: (
    input: ComputerUseKeyboardInput,
  ) => Effect.Effect<ComputerUseActionResult, ComputerUseToolError>;
  readonly screenInfo: (
    input: ComputerUseScreenInfoInput,
  ) => Effect.Effect<ComputerUseScreenInfoResult, ComputerUseToolError>;
  readonly app: (
    input: ComputerUseAppInput,
  ) => Effect.Effect<ComputerUseActionResult, ComputerUseToolError>;
  readonly wait: (
    input: ComputerUseWaitInput,
  ) => Effect.Effect<ComputerUseActionResult, ComputerUseToolError>;
}

export class ComputerUseService extends Context.Service<
  ComputerUseService,
  ComputerUseServiceShape
>()("t3/computerUse/ComputerUseService") {}

export const DEFAULT_MAX_SCREENSHOT_DIMENSION = 1280;
export const COMMAND_TIMEOUT_MS = 15_000;

export function validateAppName(name: string | undefined): string | ComputerUseToolError {
  if (!name || !/^[\p{L}\p{N}]/u.test(name) || /[^\p{L}\p{M}\p{N} ._+'(),-]/u.test(name)) {
    return new ComputerUseToolError({
      code: "invalid_input",
      message: "App action 'activate' requires an app name, not a path or command.",
    });
  }
  return name;
}

export function validateOpenUrl(value: string | undefined): string | ComputerUseToolError {
  if (value && /^https?:\/\//i.test(value) && !/[\p{Cc}]/u.test(value)) {
    const url = URL.parse(value);
    if (url && (url.protocol === "http:" || url.protocol === "https:")) return url.href;
  }
  return new ComputerUseToolError({
    code: "invalid_input",
    message: "App action 'open_url' requires an absolute HTTP or HTTPS URL.",
  });
}

/** Parse width and height from a PNG IHDR chunk without spawning an external process. */
export function parsePngDimensions(png: Uint8Array): {
  readonly width: number;
  readonly height: number;
} {
  if (png.length < 24) return { width: 0, height: 0 };
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const isPng =
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(12) === 0x49484452;
  return isPng
    ? { width: view.getUint32(16), height: view.getUint32(20) }
    : { width: 0, height: 0 };
}

/** Map screenshot pixel coordinates to screen coordinates (logical points on macOS, pixels on Windows). */
export function mapScreenshotPointToScreen(
  x: number,
  y: number,
  bounds: LastScreenshotBounds,
): { readonly x: number; readonly y: number } {
  const originX = bounds.region?.x ?? 0;
  const originY = bounds.region?.y ?? 0;
  const targetWidth = bounds.region?.width ?? bounds.screenWidth;
  const targetHeight = bounds.region?.height ?? bounds.screenHeight;
  const scaleX = bounds.imageWidth > 0 ? targetWidth / bounds.imageWidth : 1;
  const scaleY = bounds.imageHeight > 0 ? targetHeight / bounds.imageHeight : 1;
  return {
    x: Math.round(originX + x * scaleX),
    y: Math.round(originY + y * scaleY),
  };
}

/** Remembers the last screenshot per thread so `fromScreenshot` coordinates can be scaled back. */
export function makeScreenshotScopes() {
  const lastScreenshots = new Map<string, LastScreenshotBounds>();
  const set = (scopeKey: string, bounds: LastScreenshotBounds) => {
    lastScreenshots.delete(scopeKey);
    lastScreenshots.set(scopeKey, bounds);
    if (lastScreenshots.size > 64) {
      const oldest = lastScreenshots.keys().next().value;
      if (oldest !== undefined) lastScreenshots.delete(oldest);
    }
  };
  const resolveCoords = (
    rawX: number | undefined,
    rawY: number | undefined,
    fromScreenshot: boolean | undefined,
    info: ComputerUseScreenInfoResult,
    scopeKey: string,
  ): { readonly x: number; readonly y: number } => {
    const baseX = rawX ?? info.cursorX;
    const baseY = rawY ?? info.cursorY;
    const lastScreenshot = lastScreenshots.get(scopeKey);
    const mapped =
      fromScreenshot && lastScreenshot !== undefined && rawX !== undefined && rawY !== undefined
        ? mapScreenshotPointToScreen(baseX, baseY, lastScreenshot)
        : { x: baseX, y: baseY };
    return {
      x: Math.max(0, Math.min(info.screenWidth - 1, Math.round(mapped.x))),
      y: Math.max(0, Math.min(info.screenHeight - 1, Math.round(mapped.y))),
    };
  };
  return { set, resolveCoords };
}

const MODIFIER_ALIASES: Readonly<Record<string, ComputerUseModifier>> = {
  cmd: "cmd",
  command: "cmd",
  super: "cmd",
  meta: "cmd",
  win: "cmd",
  windows: "cmd",
  shift: "shift",
  alt: "alt",
  option: "alt",
  opt: "alt",
  ctrl: "ctrl",
  control: "ctrl",
};

export interface ParsedKeyCombo {
  readonly keyCode: number;
  readonly keyName: string;
  readonly modifiers: ReadonlyArray<ComputerUseModifier>;
}

export function parseKeyCombo(
  combo: string,
  keyCodes: Readonly<Record<string, number>>,
): ParsedKeyCombo | null {
  const parts = combo
    .trim()
    .toLowerCase()
    .split("+")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) return null;

  const keyName = parts[parts.length - 1]!;
  const keyCode = keyCodes[keyName];
  if (keyCode === undefined) return null;

  const modifiers: Array<ComputerUseModifier> = [];
  for (let i = 0; i < parts.length - 1; i++) {
    const mod = MODIFIER_ALIASES[parts[i]!];
    if (mod === undefined) return null;
    if (!modifiers.includes(mod)) modifiers.push(mod);
  }

  return { keyCode, keyName, modifiers };
}

export const mouseActionSummary = (
  input: ComputerUseMouseInput,
  start: { readonly x: number; readonly y: number },
  end: { readonly x: number; readonly y: number },
): string =>
  input.action === "drag"
    ? `Dragged from (${start.x}, ${start.y}) to (${end.x}, ${end.y}).`
    : input.action === "scroll"
      ? `Scrolled (${input.deltaX ?? 0}, ${input.deltaY ?? 0}) at (${start.x}, ${start.y}).`
      : `Performed ${input.action} at (${start.x}, ${start.y}).`;
