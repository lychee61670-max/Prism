import {
  EnvironmentId,
  OrchestratorMcpDelegateTaskInput,
  ProviderInstanceId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { localPlanExecutionPrompt } from "./localPlanExecution";

const decodeDelegateInput = Schema.decodeUnknownSync(OrchestratorMcpDelegateTaskInput);

it("asks the planner to delegate asynchronously and only review the outcome", () => {
  const target = {
    environmentId: EnvironmentId.make("studio-mac"),
    providerInstanceId: ProviderInstanceId.make("mlx"),
    model: "qwen-coder",
  };
  const prompt = localPlanExecutionPrompt(target, "handoff-1");
  const handoff = JSON.parse(prompt.split("\n\n")[2]!);
  const task = "Implement the approved plan.";
  expect(decodeDelegateInput({ ...handoff, task })).toEqual({
    mode: "async",
    isolation: "shared",
    interactionMode: "default",
    role: "implementation",
    clientRequestId: "handoff-1",
    target: { ...target, driverKind: "local" },
    task,
  });
  expect(prompt).toContain("Do not implement the plan yourself");
  expect(prompt).toContain("review the result against the agreed plan without making changes");
});
