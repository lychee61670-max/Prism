// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeProcess from "node:process";
import { describe, expect, it } from "@effect/vitest";

import { makeWindowsDesktopShell } from "./WindowsDesktopShell.ts";

const workerSource = `
const readline = require("node:readline");
readline.createInterface({ input: process.stdin }).on("line", (frame) => {
  const { op, text } = JSON.parse(Buffer.from(frame, "base64").toString("utf8"));
  if (op === "crash") {
    process.stderr.write("simulated worker crash", () => process.exit(1));
    return;
  }
  console.log(JSON.stringify({ ok: op !== "error", text }));
});
`;

describe("WindowsDesktopShell", () => {
  it("serializes framed requests, restarts after a crash, and cleans up on shutdown", async () => {
    let starts = 0;
    let cleanups = 0;
    const shell = makeWindowsDesktopShell(async () => {
      starts++;
      const child = NodeChildProcess.spawn(NodeProcess.execPath, ["-e", workerSource]);
      return {
        child,
        async cleanup() {
          cleanups++;
        },
      };
    });
    try {
      const results = await Promise.all([
        shell.request({ op: "type", text: "你好\r\n🌍" }),
        shell.request({ op: "error" }),
        shell.request({ op: "desktopScreenshot" }),
      ]);
      expect(results).toEqual([{ ok: true, text: "你好\r\n🌍" }, { ok: false }, { ok: true }]);
      expect(starts).toBe(1);
      await expect(shell.request({ op: "crash" })).rejects.toThrow("simulated worker crash");
      await expect(shell.request({ op: "info" })).resolves.toEqual({ ok: true });
      expect(starts).toBe(2);
      expect(cleanups).toBe(1);
    } finally {
      await shell.dispose();
    }
    expect(cleanups).toBe(2);
    await expect(shell.request({ op: "info" })).rejects.toThrow("shut down");
    expect(starts).toBe(2);
  });
});
