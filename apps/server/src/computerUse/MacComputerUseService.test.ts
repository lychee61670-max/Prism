import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";

import { mapScreenshotPointToScreen, parsePngDimensions } from "./ComputerUseService.ts";
import { makeMacComputerUseService, parseMacKeyCombo } from "./MacComputerUseService.ts";

describe("MacComputerUseService", () => {
  it("parses macOS key combos including modifiers and special keys", () => {
    expect(parseMacKeyCombo("cmd+c")).toEqual({
      keyCode: 8,
      keyName: "c",
      modifiers: ["cmd"],
    });
    expect(parseMacKeyCombo("Command + Shift + 4")).toEqual({
      keyCode: 21,
      keyName: "4",
      modifiers: ["cmd", "shift"],
    });
    expect(parseMacKeyCombo("return")).toEqual({
      keyCode: 36,
      keyName: "return",
      modifiers: [],
    });
    expect(parseMacKeyCombo("ctrl+option+space")).toEqual({
      keyCode: 49,
      keyName: "space",
      modifiers: ["ctrl", "alt"],
    });
    expect(parseMacKeyCombo("")).toBeNull();
    expect(parseMacKeyCombo("cmd+not_a_key")).toBeNull();
    expect(parseMacKeyCombo("badmod+a")).toBeNull();
  });

  it("maps screenshot pixel coordinates to logical screen points (full screen and region)", () => {
    expect(
      mapScreenshotPointToScreen(640, 480, {
        screenWidth: 1600,
        screenHeight: 1200,
        imageWidth: 1280,
        imageHeight: 960,
      }),
    ).toEqual({ x: 800, y: 600 });

    expect(
      mapScreenshotPointToScreen(100, 50, {
        screenWidth: 1600,
        screenHeight: 1200,
        imageWidth: 200,
        imageHeight: 100,
        region: { x: 400, y: 300, width: 400, height: 200 },
      }),
    ).toEqual({ x: 600, y: 400 });
  });

  it("reads PNG IHDR dimensions and returns zeros for invalid bytes", () => {
    const validHeader = new Uint8Array(24);
    const view = new DataView(validHeader.buffer);
    view.setUint32(0, 0x89504e47);
    view.setUint32(4, 0x0d0a1a0a);
    view.setUint32(12, 0x49484452);
    view.setUint32(16, 1280);
    view.setUint32(20, 720);

    expect(parsePngDimensions(validHeader)).toEqual({ width: 1280, height: 720 });
    expect(parsePngDimensions(new Uint8Array(10))).toEqual({ width: 0, height: 0 });
  });

  it.effect.skipIf(HostProcess.Platform.defaultValue() !== "darwin")(
    "reads live macOS screen info on darwin",
    () =>
      Effect.gen(function* () {
        const service = makeMacComputerUseService();
        const info = yield* service.screenInfo({ includeApps: true });
        expect(info.screenWidth).toBeGreaterThan(0);
        expect(info.screenHeight).toBeGreaterThan(0);
        expect(Array.isArray(info.runningApps)).toBe(true);
      }),
  );
});
