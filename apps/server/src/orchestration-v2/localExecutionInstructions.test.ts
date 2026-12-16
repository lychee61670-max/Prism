import { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { localExecutionInstructions } from "./localExecutionInstructions.ts";
import { taskReport } from "../mcp/delegatedTaskModes.ts";

it("requires confirmation and reviews isolated attempts before dependent steps", () => {
  const instructions = localExecutionInstructions({
    environmentId: EnvironmentId.make("studio"),
    providerInstanceId: ProviderInstanceId.make("ollama"),
    model: "local-model",
    attempts: 3,
  });
  expect(instructions).toContain(
    'target {"environmentId":"studio","providerInstanceId":"ollama","model":"local-model","driverKind":"local"}',
  );
  expect(instructions).toContain("Do not dispatch until the user confirms");
  expect(instructions).toContain("omit target.projectId to match it");
  expect(instructions).toContain("use t3_project_list with the executor's environmentId");
  expect(instructions).toContain("Wait for accepted prerequisite results");
  expect(instructions).toContain("Use 3 attempt(s) per step");
  expect(instructions).toContain("set isolation to worktree");
  expect(instructions).toContain("wait until all have finished before comparing");
  expect(localExecutionInstructions(null)).not.toContain("delegate_task");
});

it("decodes a child's report without replacing its terminal status", () => {
  const summary = [
    "Completed.",
    "```relay-task-report",
    '{"outputs":["Dataset"],"files":["/work/data.csv"],"logs":[],"validation":["10 rows"],"status":"completed"}',
    "```",
  ].join("\n");
  expect(taskReport(summary, "failed")).toEqual({
    report: {
      outputs: ["Dataset"],
      files: ["/work/data.csv"],
      logs: [],
      validation: ["10 rows"],
      status: "failed",
    },
  });
  expect(taskReport(summary, null)).toEqual({});
  expect(taskReport(summary.replace('"Dataset"', "10"), "completed")).toEqual({});
  expect(taskReport("Plain text summary", "completed")).toEqual({});
});
