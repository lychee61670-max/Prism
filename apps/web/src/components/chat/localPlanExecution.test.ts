import {
  EnvironmentId,
  OrchestratorMcpDelegateTaskInput,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { localPlanExecutionPrompt, localPlanModels } from "./localPlanExecution";

const decodeDelegateInput = Schema.decodeUnknownSync(OrchestratorMcpDelegateTaskInput);

it("keeps custom models when discovery fails on a configured local endpoint", () => {
  const instanceId = ProviderInstanceId.make("ollama");
  const provider: ServerProvider = {
    instanceId,
    driver: ProviderDriverKind.make("local"),
    enabled: true,
    installed: true,
    version: null,
    status: "warning",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [
      { slug: "custom", name: "Custom model", capabilities: null, isCustom: true },
      { slug: "discovered", name: "Discovered model", capabilities: null, isCustom: false },
    ],
    slashCommands: [],
    skills: [],
  };
  expect(localPlanModels([provider])).toEqual([
    { providerInstanceId: instanceId, model: "custom", label: "ollama · Custom model" },
  ]);
  expect(localPlanModels([{ ...provider, auth: { status: "unknown" } }])).toEqual([]);
});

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
