import { scopeProjectRef, scopedProjectKey } from "@t3tools/client-runtime/environment";
import { availableScratchWorkspaceRoot } from "@t3tools/client-runtime/operations/projects";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  type EnvironmentId,
  type ProjectId,
  resolveEnvironmentMachineKind,
} from "@t3tools/contracts";

import type { EnvironmentOption } from "../components/BranchToolbar.logic";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { useProjects } from "../state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "../state/environments";
import { useClientSettings } from "./useSettings";

export function useLogicalProjectEnvironments(
  activeProject: EnvironmentProject | null,
  scratchDraft: boolean,
  includeAllConnectedPeers = false,
  draftLogicalProjectKey: string | null = null,
): readonly EnvironmentOption[] {
  const { environments } = useEnvironments();
  const allProjects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);

  if (!activeProject) return [];
  const environmentById = new Map(
    environments.map((environment) => [environment.environmentId, environment]),
  );
  const envs: EnvironmentOption[] = [];
  const pushEnvironment = (
    environmentId: EnvironmentId,
    projectId: ProjectId | null,
    isScratchFallback?: boolean,
  ) => {
    const environment = environmentById.get(environmentId) ?? null;
    envs.push({
      environmentId,
      projectId,
      label: environment?.label ?? environmentId,
      isPrimary: environmentId === primaryEnvironmentId,
      machine: resolveEnvironmentMachineKind(environment?.serverConfig ?? null),
      ...(isScratchFallback ? { isScratchFallback: true } : {}),
    });
  };
  const priorRepoProject =
    scratchDraft && draftLogicalProjectKey
      ? (allProjects.find((p) => {
          const environment = environmentById.get(p.environmentId);
          const scratchRoot = environment?.serverConfig?.scratchWorkspaceRoot ?? null;
          if (isScratchProject(p, scratchRoot)) return false;
          return (
            deriveLogicalProjectKeyFromSettings(p, projectGroupingSettings) ===
              draftLogicalProjectKey ||
            scopedProjectKey(scopeProjectRef(p.environmentId, p.id)) === draftLogicalProjectKey
          );
        }) ?? null)
      : null;

  if (scratchDraft && priorRepoProject === null) {
    for (const environment of environments) {
      const scratchRoot = availableScratchWorkspaceRoot(
        environment.connection.phase,
        environment.serverConfig,
      );
      if (scratchRoot === null && environment.environmentId !== activeProject.environmentId)
        continue;
      const scratchProject =
        environment.environmentId === activeProject.environmentId
          ? activeProject
          : allProjects.find(
              (p) =>
                p.environmentId === environment.environmentId && isScratchProject(p, scratchRoot),
            );
      pushEnvironment(environment.environmentId, scratchProject?.id ?? null);
    }
  } else {
    const repoAnchor = priorRepoProject ?? activeProject;
    const logicalKey = deriveLogicalProjectKeyFromSettings(repoAnchor, projectGroupingSettings);
    const seen = new Set<string>();
    for (const p of allProjects) {
      if (seen.has(p.environmentId)) continue;
      if (deriveLogicalProjectKeyFromSettings(p, projectGroupingSettings) !== logicalKey) continue;
      seen.add(p.environmentId);
      pushEnvironment(p.environmentId, p.id);
    }
    if (includeAllConnectedPeers || priorRepoProject !== null) {
      for (const environment of environments) {
        if (seen.has(environment.environmentId)) continue;
        const isActiveScratchFallback =
          priorRepoProject !== null && environment.environmentId === activeProject.environmentId;
        const scratchRoot = availableScratchWorkspaceRoot(
          environment.connection.phase,
          environment.serverConfig,
        );
        if (scratchRoot === null && !isActiveScratchFallback) continue;
        const scratchProject = isActiveScratchFallback
          ? activeProject
          : allProjects.find(
              (p) =>
                p.environmentId === environment.environmentId && isScratchProject(p, scratchRoot),
            );
        seen.add(environment.environmentId);
        pushEnvironment(environment.environmentId, scratchProject?.id ?? null, true);
      }
    }
  }
  envs.sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    if (Boolean(a.isScratchFallback) !== Boolean(b.isScratchFallback)) {
      return a.isScratchFallback ? 1 : -1;
    }
    return a.label.localeCompare(b.label);
  });
  return envs;
}
