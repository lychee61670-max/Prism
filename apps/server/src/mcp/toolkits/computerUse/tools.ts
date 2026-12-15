import {
  ComputerUseActionResult,
  ComputerUseAppInput,
  ComputerUseKeyboardInput,
  ComputerUseMouseInput,
  ComputerUseScreenInfoInput,
  ComputerUseScreenInfoResult,
  ComputerUseScreenshotInput,
  ComputerUseScreenshotResult,
  ComputerUseToolError,
  ComputerUseWaitInput,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import * as MacComputerUseService from "../../../computerUse/MacComputerUseService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const dependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
  MacComputerUseService.ComputerUseService,
];

const ComputerUseToolFailure = Schema.Union([ComputerUseToolError, OrchestratorMcpFailure]);

export const ComputerScreenshotTool = Tool.make("computer_screenshot", {
  description:
    "Capture the macOS desktop screen (or a region) as a PNG image and return screen size, image size, frontmost app, and Accessibility permission status.",
  parameters: ComputerUseScreenshotInput,
  success: ComputerUseScreenshotResult,
  failure: ComputerUseToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Computer Screenshot")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenUnlessComputerUse);

const ComputerMouseTool = Tool.make("computer_mouse", {
  description:
    "Control the macOS mouse cursor: move, click, double_click, right_click, drag, or scroll. Set fromScreenshot: true to use coordinates directly from the last computer_screenshot image.",
  parameters: ComputerUseMouseInput,
  success: ComputerUseActionResult,
  failure: ComputerUseToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Computer Mouse")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenUnlessComputerUse);

const ComputerKeyboardTool = Tool.make("computer_keyboard", {
  description:
    "Type text (including Unicode/CJK) or press macOS keys and shortcuts (e.g. 'return', 'escape', 'cmd+c', 'cmd+space', 'cmd+shift+4').",
  parameters: ComputerUseKeyboardInput,
  success: ComputerUseActionResult,
  failure: ComputerUseToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Computer Keyboard")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenUnlessComputerUse);

const ComputerScreenInfoTool = Tool.make("computer_screen_info", {
  description:
    "Inspect the macOS screen dimensions, cursor position, frontmost app, Accessibility permission status, and running desktop apps.",
  parameters: ComputerUseScreenInfoInput,
  success: ComputerUseScreenInfoResult,
  failure: ComputerUseToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Computer Screen Info")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenUnlessComputerUse);

const ComputerAppTool = Tool.make("computer_app", {
  description:
    "Activate (or launch) a macOS app by name (e.g. 'Safari', 'Finder', 'Terminal') or open a URL/file path.",
  parameters: ComputerUseAppInput,
  success: ComputerUseActionResult,
  failure: ComputerUseToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Computer App")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenUnlessComputerUse);

const ComputerWaitTool = Tool.make("computer_wait", {
  description: "Pause briefly (0.1 to 10 seconds) while a macOS app or UI transition finishes.",
  parameters: ComputerUseWaitInput,
  success: ComputerUseActionResult,
  failure: ComputerUseToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Computer Wait")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenUnlessComputerUse);

export const ComputerUseStandardToolkit = Toolkit.make(
  ComputerMouseTool,
  ComputerKeyboardTool,
  ComputerScreenInfoTool,
  ComputerAppTool,
  ComputerWaitTool,
);

export const ComputerUseScreenshotToolkit = Toolkit.make(ComputerScreenshotTool);

export const ComputerUseToolkit = Toolkit.make(
  ComputerScreenshotTool,
  ComputerMouseTool,
  ComputerKeyboardTool,
  ComputerScreenInfoTool,
  ComputerAppTool,
  ComputerWaitTool,
);
