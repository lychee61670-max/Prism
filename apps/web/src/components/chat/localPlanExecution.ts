import {
  isProviderAvailable,
  ProviderDriverKind,
  type EnvironmentId,
  type OrchestratorMcpDelegateTaskInput,
  type PeerLinkName,
  type ProjectId,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";

const LOCAL_DRIVER = ProviderDriverKind.make("local");

export function isDelegationTargetAvailable(
  target: EnvironmentId,
  sources: ReadonlyArray<{ readonly environmentId: EnvironmentId }>,
  peers: ReadonlyMap<EnvironmentId, ReadonlyArray<PeerLinkName>>,
): boolean {
  return (
    sources.length > 0 &&
    sources.every(
      ({ environmentId }) =>
        environmentId === target ||
        peers
          .get(environmentId)
          ?.some((link) => link.environmentId === target && link.canDelegate === true),
    )
  );
}

export interface LocalPlanTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly model: string;
}

interface LocalPlanProject {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly repositoryIdentity?: { readonly canonicalKey: string } | null | undefined;
}

export function localPlanRemoteProjects(
  source: LocalPlanProject | null,
  projects: ReadonlyArray<LocalPlanProject>,
): ReadonlyMap<EnvironmentId, ProjectId> {
  const key = source?.repositoryIdentity?.canonicalKey;
  const matches = new Map<EnvironmentId, ProjectId | null>();
  if (key === undefined) return new Map();
  for (const project of projects) {
    if (
      project.environmentId === source?.environmentId ||
      project.repositoryIdentity?.canonicalKey !== key
    )
      continue;
    matches.set(project.environmentId, matches.has(project.environmentId) ? null : project.id);
  }
  return new Map(
    [...matches].flatMap(([environmentId, id]) => (id === null ? [] : [[environmentId, id]])),
  );
}

export function localPlanModels(providers: ReadonlyArray<ServerProvider>) {
  return providers
    .filter(
      (provider) =>
        provider.driver === LOCAL_DRIVER &&
        provider.enabled &&
        isProviderAvailable(provider) &&
        (provider.status === "ready" ||
          (provider.status === "warning" &&
            provider.installed &&
            provider.auth.status === "authenticated")),
    )
    .flatMap((provider) =>
      provider.models
        .filter((model) => provider.status === "ready" || model.isCustom)
        .map((model) => ({
          providerInstanceId: provider.instanceId,
          model: model.slug,
          label: `${provider.displayName ?? provider.instanceId} · ${model.name}`,
        })),
    );
}

export function localPlanExecutionPrompt(target: LocalPlanTarget, clientRequestId: string): string {
  const handoff = {
    target: { ...target, driverKind: LOCAL_DRIVER },
    role: "implementation",
    isolation: "shared",
    mode: "async",
    interactionMode: "default",
    clientRequestId,
  } satisfies Omit<OrchestratorMcpDelegateTaskInput, "task">;

  return [
    "I approve the plan we discussed. Have the selected local model implement it, then review its work here. Continue in the language we used to discuss the plan.",
    "Call Relay's delegate_task tool once with the following arguments plus a self-contained task containing the agreed plan, constraints and verification steps. The implementer does not get our chat history; do not include secrets.",
    JSON.stringify(handoff),
    "Use the exact target shown above. Do not implement the plan yourself or substitute another environment, provider, or model. If delegation fails, tell me why and stop.",
    "After the tool starts the task, end your turn so Relay can wake this chat when the task finishes. Do not poll.",
    "When Relay reports completion, review the result against the agreed plan without making changes. Inspect the actual changes and verification evidence when accessible. If the changes are in another environment and you cannot inspect them, say so and distinguish the implementer's claims from what you verified. Report findings, missing checks, and your verdict. If implementation failed or was cancelled, report that instead of claiming success.",
  ].join("\n\n");
}
