// @effect-diagnostics nodeBuiltinImport:off
import * as NodeVM from "node:vm";
import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";

import { mapScreenshotPointToScreen, parsePngDimensions } from "./ComputerUseService.ts";
import {
  JXA_TYPE_TEXT,
  makeMacComputerUseService,
  parseMacKeyCombo,
} from "./MacComputerUseService.ts";

function runPasteScript(event: "paste" | "copy" | "timeout") {
  function makeItem() {
    const data = new Map<string, string>();
    return {
      get types() {
        return array(Array.from(data.keys()));
      },
      dataForType: (type: string) => data.get(type),
      setDataForType(value: string, type: string) {
        data.set(type, value);
        return true;
      },
      setStringForType(value: string, type: string) {
        return this.setDataForType(value, type);
      },
      setDataProviderForTypes: () => true,
    };
  }
  function array<T>(elements: T[]) {
    return {
      get count() {
        return elements.length;
      },
      objectAtIndex: (i: number) => elements[i],
      addObject: (item: T) => elements.push(item),
    };
  }
  const textType = "public.utf8-plain-text";
  const original = makeItem();
  original.setDataForType("original", textType);
  original.setDataForType("original image", "public.png");
  let current = array([original]);
  let provide: ((pb: unknown, item: ReturnType<typeof makeItem>, type: string) => void) | undefined;
  let timeLeft = 2;
  let pasted: string | undefined;
  const pb = {
    changeCount: 0,
    get pasteboardItems() {
      return current;
    },
    writeObjects(items: typeof current) {
      current = items;
      this.changeCount++;
      return true;
    },
    get clearContents() {
      current = array<ReturnType<typeof makeItem>>([]);
      return ++this.changeCount;
    },
    stringForType: (type: string) => current.objectAtIndex(0)?.dataForType(type),
  };
  const result: string = NodeVM.runInNewContext(JXA_TYPE_TEXT, {
    INPUT: { text: "你好 🌍", keyCode: 9 },
    ObjC: {
      import: () => {},
      unwrap: (value: unknown) => value,
      registerSubclass: (definition: {
        methods: Record<string, { implementation: typeof provide }>;
      }) => {
        provide = definition.methods["pasteboard:item:provideDataForType:"]?.implementation;
      },
    },
    $: {
      AXIsProcessTrusted: () => true,
      NSPasteboard: { generalPasteboard: pb },
      NSMutableArray: { array: array([]) },
      NSPasteboardItem: {
        alloc: {
          get init() {
            return makeItem();
          },
        },
      },
      NSData: { dataWithData: (data: string) => data },
      RelayPasteDataProvider: { alloc: { init: {} } },
      NSArray: { arrayWithObject: (item: ReturnType<typeof makeItem>) => array([item]) },
      NSUUID: { UUID: { UUIDString: "our-clipboard-token" } },
      NSPasteboardTypeString: textType,
      CGEventCreateKeyboardEvent: () => ({}),
      CGEventSetFlags: () => {},
      CGEventPost: () => {},
      NSDate: {
        dateWithTimeIntervalSinceNow: () => ({
          get timeIntervalSinceNow() {
            return timeLeft;
          },
        }),
      },
      NSRunLoop: {
        currentRunLoop: {
          runModeBeforeDate() {
            if (event === "paste") {
              const item = current.objectAtIndex(0)!;
              provide?.(pb, item, textType);
              pasted = item.dataForType(textType);
            } else if (event === "copy") {
              void pb.clearContents;
              const copied = makeItem();
              copied.setDataForType("new copy", textType);
              pb.writeObjects(array([copied]));
            }
            timeLeft = 0;
          },
        },
      },
    },
  });
  return {
    result: JSON.parse(result) as unknown,
    pasted,
    text: pb.stringForType(textType),
    image: pb.stringForType("public.png"),
  };
}

describe("MacComputerUseService", () => {
  it("waits for the pasted data request before restoring clipboard formats", () => {
    expect(runPasteScript("paste")).toEqual({
      result: { ok: true },
      pasted: "你好 🌍",
      text: "original",
      image: "original image",
    });
  });

  it("restores only if the paste timed out and the clipboard is still ours", () => {
    expect(runPasteScript("timeout")).toMatchObject({
      result: { ok: false, error: "paste_not_confirmed" },
      text: "original",
      image: "original image",
    });
    expect(runPasteScript("copy")).toMatchObject({
      result: { ok: false, error: "paste_not_confirmed" },
      text: "new copy",
    });
  });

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
