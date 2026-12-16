import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { isDelegationTargetAvailable, localPlanModels } from "./localPlanExecution";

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
