import {
  isProviderAvailable,
  ProviderDriverKind,
  type EnvironmentId,
  type PeerLinkName,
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
