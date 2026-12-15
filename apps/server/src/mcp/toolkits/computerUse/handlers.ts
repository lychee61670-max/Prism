import { ComputerUseToolError } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as MacComputerUseService from "../../../computerUse/MacComputerUseService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import {
  ComputerUseScreenshotToolkit,
  ComputerUseStandardToolkit,
  ComputerUseToolkit,
} from "./tools.ts";

const requireComputerUseAccess = Effect.gen(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  if (scope.computerUse !== true) {
    return yield* new ComputerUseToolError({
      code: "disabled",
      message:
        "Computer Use is disabled. Enable 'Mac Computer Use' in Prism Settings -> MCP Servers to allow agents to view and control your Mac.",
    });
  }
  return scope;
});

const handlers = {
  computer_screenshot: McpToolAccess.actsAsFullAccessCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* requireComputerUseAccess;
      const computerUse = yield* MacComputerUseService.ComputerUseService;
      return yield* computerUse.screenshot(input, scope.thread?.threadId);
    }),
  ),
  computer_mouse: McpToolAccess.actsAsFullAccessCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* requireComputerUseAccess;
      const computerUse = yield* MacComputerUseService.ComputerUseService;
      return yield* computerUse.mouse(input, scope.thread?.threadId);
    }),
  ),
  computer_keyboard: McpToolAccess.actsAsFullAccessCaller((input) =>
    Effect.gen(function* () {
      yield* requireComputerUseAccess;
      const computerUse = yield* MacComputerUseService.ComputerUseService;
      return yield* computerUse.keyboard(input);
    }),
  ),
  computer_screen_info: McpToolAccess.actsAsFullAccessCaller((input) =>
    Effect.gen(function* () {
      yield* requireComputerUseAccess;
      const computerUse = yield* MacComputerUseService.ComputerUseService;
      return yield* computerUse.screenInfo(input);
    }),
  ),
  computer_app: McpToolAccess.actsAsFullAccessCaller((input) =>
    Effect.gen(function* () {
      yield* requireComputerUseAccess;
      const computerUse = yield* MacComputerUseService.ComputerUseService;
      return yield* computerUse.app(input);
    }),
  ),
  computer_wait: McpToolAccess.actsAsFullAccessCaller((input) =>
    Effect.gen(function* () {
      yield* requireComputerUseAccess;
      const computerUse = yield* MacComputerUseService.ComputerUseService;
      return yield* computerUse.wait(input);
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof ComputerUseToolkit.tools>;

const { computer_screenshot, ...standardHandlers } = handlers;

export const layerStandard = McpToolAccess.toLayer(ComputerUseStandardToolkit, standardHandlers);

export const layerScreenshot = McpToolAccess.toLayer(ComputerUseScreenshotToolkit, {
  computer_screenshot,
});
