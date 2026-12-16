import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";

export type ProjectPresentation = Pick<
  EnvironmentProject,
  "environmentId" | "workspaceRoot" | "title"
>;
