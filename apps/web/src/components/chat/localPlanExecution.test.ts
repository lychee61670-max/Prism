import {
  EnvironmentId,
  OrchestratorMcpDelegateTaskInput,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import {
  isDelegationTargetAvailable,
  localPlanExecutionPrompt,
  localPlanModels,
  localPlanRemoteProjects,
} from "./localPlanExecution";

const decodeDelegateInput = Schema.decodeUnknownSync(OrchestratorMcpDelegateTaskInput);

it("offers a default executor only when every selected server can delegate to it", () => {
  const first = EnvironmentId.make("first");
  const second = EnvironmentId.make("second");
  const peer = EnvironmentId.make("peer");
  const readOnly = EnvironmentId.make("read-only");
  const peers = new Map([
    [first, [{ environmentId: peer, label: "Peer", canDelegate: true }]],
    [
      second,
      [
        { environmentId: peer, label: "Peer", canDelegate: true },
        { environmentId: readOnly, label: "Read-only", canDelegate: false },
      ],
    ],
  ]);
  const sources = [{ environmentId: first }, { environmentId: second }];
  expect(isDelegationTargetAvailable(peer, sources, peers)).toBe(true);
  expect(isDelegationTargetAvailable(readOnly, sources.slice(1), peers)).toBe(false);
  expect(isDelegationTargetAvailable(EnvironmentId.make("unlinked"), sources, peers)).toBe(false);
  expect(isDelegationTargetAvailable(first, sources, peers)).toBe(false);
  expect(isDelegationTargetAvailable(first, sources.slice(0, 1), peers)).toBe(true);
});

it("maps only peers with one matching project for the source repository", () => {
  const source = {
    environmentId: EnvironmentId.make("home"),
    id: ProjectId.make("source-project"),
    repositoryIdentity: { canonicalKey: "repo" },
  };
  const peer = {
    ...source,
    environmentId: EnvironmentId.make("peer"),
    id: ProjectId.make("match"),
  };
  const ambiguous = { ...source, environmentId: EnvironmentId.make("ambiguous") };
  const projects = [
    source,
    peer,
    ambiguous,
    { ...ambiguous, id: ProjectId.make("another") },
    {
      ...source,
      environmentId: EnvironmentId.make("different"),
      repositoryIdentity: { canonicalKey: "other" },
    },
  ];
  expect(localPlanRemoteProjects(source, projects)).toEqual(
    new Map([[peer.environmentId, peer.id]]),
  );
  expect(localPlanRemoteProjects({ ...source, repositoryIdentity: null }, projects).size).toBe(0);
});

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
    projectId: ProjectId.make("studio-project"),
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
