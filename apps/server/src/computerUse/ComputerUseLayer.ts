import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { ComputerUseService } from "./ComputerUseService.ts";
import { makeMacComputerUseService } from "./MacComputerUseService.ts";
import { makeWindowsComputerUseService } from "./WindowsComputerUseService.ts";
import * as WindowsDesktopShell from "./WindowsDesktopShell.ts";

export const layer = Layer.effect(
  ComputerUseService,
  Effect.gen(function* () {
    if ((yield* HostProcess.Platform) !== "win32") return makeMacComputerUseService();
    return makeWindowsComputerUseService(yield* WindowsDesktopShell.WindowsDesktopShell);
  }),
).pipe(Layer.provideMerge(WindowsDesktopShell.layer));
