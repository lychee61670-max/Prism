import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { ComputerUseService } from "./ComputerUseService.ts";
import { makeMacComputerUseService } from "./MacComputerUseService.ts";
import { makeWindowsComputerUseService } from "./WindowsComputerUseService.ts";

export const layer = Layer.effect(
  ComputerUseService,
  Effect.map(HostProcess.Platform, (platform) =>
    platform === "win32" ? makeWindowsComputerUseService() : makeMacComputerUseService(),
  ),
);
