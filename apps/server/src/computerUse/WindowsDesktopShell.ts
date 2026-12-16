// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";
import * as NodeReadline from "node:readline";
import * as NodeTimers from "node:timers";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { COMMAND_TIMEOUT_MS } from "./ComputerUseService.ts";
import { WINDOWS_NATIVE_SOURCE, WINDOWS_SCRIPT_SOURCE } from "./WindowsComputerUseNative.ts";

export interface WindowsDesktopResponse {
  readonly ok: boolean;
  readonly code?: "invalid_input" | "execution_failed";
  readonly message?: string;
}

export class WindowsDesktopShell extends Context.Service<
  WindowsDesktopShell,
  { readonly request: (payload: Record<string, unknown>) => Promise<WindowsDesktopResponse> }
>()("t3/computerUse/WindowsDesktopShell") {}

async function startHelper() {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "relay-computer-use-"));
  const cleanup = () => NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => {});
  try {
    const scriptPath = NodePath.join(dir, "computer-use.ps1");
    await NodeFSP.writeFile(scriptPath, WINDOWS_SCRIPT_SOURCE, { encoding: "utf8", flag: "wx" });
    await NodeFSP.writeFile(NodePath.join(dir, "native.cs"), WINDOWS_NATIVE_SOURCE, {
      encoding: "utf8",
      flag: "wx",
    });
    const executable = NodePath.win32.join(
      NodeProcess.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    const child = NodeChildProcess.spawn(
      executable,
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
      { cwd: dir, windowsHide: true },
    );
    return { child, cleanup };
  } catch (cause) {
    await cleanup();
    throw cause;
  }
}

function connect(
  child: NodeChildProcess.ChildProcessWithoutNullStreams,
  cleanup: () => Promise<void>,
) {
  let stderr = "";
  let failure: Error | undefined;
  let pending:
    | {
        readonly resolve: (response: WindowsDesktopResponse) => void;
        readonly reject: (error: Error) => void;
        readonly timer: ReturnType<typeof NodeTimers.setTimeout>;
      }
    | undefined;
  const output = NodeReadline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  const stop = (error: Error) => {
    if (failure) return;
    failure = error;
    if (pending) {
      NodeTimers.clearTimeout(pending.timer);
      pending.reject(error);
      pending = undefined;
    }
    child.kill();
  };

  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-4096);
  });
  child.on("error", stop);
  child.stdin.on("error", stop);
  child.stdout.on("error", stop);
  child.stderr.on("error", stop);
  child.on("close", (code) => {
    stop(new Error(stderr.trim() || `PowerShell helper exited (${code}).`));
  });
  const closed = new Promise<void>((resolve) => {
    child.once("close", () => {
      output.close();
      void cleanup().finally(resolve);
    });
  });
  output.on("line", (line) => {
    if (failure) return;
    try {
      const response = JSON.parse(line) as WindowsDesktopResponse | null;
      if (!pending || typeof response?.ok !== "boolean") throw new Error();
      NodeTimers.clearTimeout(pending.timer);
      pending.resolve(response);
      pending = undefined;
    } catch {
      stop(new Error("Invalid response from the PowerShell helper."));
    }
  });

  return {
    get failed() {
      return failure !== undefined || child.exitCode !== null || child.signalCode !== null;
    },
    request: (payload: Record<string, unknown>) =>
      new Promise<WindowsDesktopResponse>((resolve, reject) => {
        const frame = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
        // @effect-diagnostics-next-line globalTimers:off -- The Node child owns its real-time IPC deadline.
        const timer = NodeTimers.setTimeout(
          () => stop(new Error("PowerShell helper timed out.")),
          COMMAND_TIMEOUT_MS * 2,
        );
        pending = { resolve, reject, timer };
        child.stdin.write(frame + "\n");
      }),
    async dispose() {
      stop(new Error("PowerShell helper was shut down."));
      await closed;
    },
  };
}

export function makeWindowsDesktopShell(start = startHelper) {
  let worker: ReturnType<typeof connect> | undefined;
  let tail = Promise.resolve();
  let disposed = false;
  return {
    request(payload: Record<string, unknown>) {
      const result = tail.then(async () => {
        if (disposed) throw new Error("PowerShell helper was shut down.");
        if (worker?.failed) {
          await worker.dispose();
          worker = undefined;
        }
        if (!worker && !disposed) {
          const { child, cleanup } = await start();
          worker = connect(child, cleanup);
        }
        if (disposed || !worker) throw new Error("PowerShell helper was shut down.");
        return worker.request(payload);
      });
      tail = result.then(
        () => {},
        () => {},
      );
      return result;
    },
    async dispose() {
      disposed = true;
      await worker?.dispose();
      await tail;
      await worker?.dispose();
    },
  };
}

export const layer = Layer.effect(
  WindowsDesktopShell,
  Effect.gen(function* () {
    const shell = makeWindowsDesktopShell();
    yield* Effect.addFinalizer(() => Effect.promise(() => shell.dispose()));
    return shell;
  }),
);
