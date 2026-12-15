import {
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { Dialog, DialogPopup } from "../ui/dialog";
import { LocalPlanExecutionForm } from "./LocalPlanExecutionAction";

const home = EnvironmentId.make("home");
const peer = EnvironmentId.make("peer");
const other = EnvironmentId.make("not-linked");
const readOnly = EnvironmentId.make("read-only");
const missingProject = EnvironmentId.make("missing-project");
const peerProject = ProjectId.make("peer-project");
const ollama = ProviderInstanceId.make("ollama");
const mlx = ProviderInstanceId.make("mlx");

function provider(
  instanceId: ProviderInstanceId,
  displayName: string,
  model: string,
  driver: string = "local",
): ServerProvider {
  return {
    instanceId,
    driver: ProviderDriverKind.make(driver),
    displayName,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [{ slug: model, name: model, capabilities: null, isCustom: false }],
    slashCommands: [],
    skills: [],
  };
}

describe("local plan execution", () => {
  it("requires a local model and uses the exact selection on the linked machine", async () => {
    const onExecute = vi.fn(async () => {});
    await using screen = await render(
      <Dialog open>
        <DialogPopup>
          <LocalPlanExecutionForm
            environmentId={home}
            links={[
              {
                environmentId: peer,
                label: "Studio Mac",
                access: "approval-required",
                status: "reachable",
              },
              {
                environmentId: readOnly,
                label: "Read-only Mac",
                access: "read-only",
                status: "reachable",
              },
              {
                environmentId: missingProject,
                label: "No matching project",
                access: "approval-required",
                status: "reachable",
              },
            ]}
            providersByEnvironment={
              new Map([
                [
                  home,
                  [
                    provider(ollama, "Ollama", "qwen-coder"),
                    provider(mlx, "Codex", "gpt", "codex"),
                    provider(mlx, "Disabled local provider", "disabled-model"),
                  ],
                ],
                [peer, [provider(mlx, "MLX-LM", "qwen-coder")]],
                [other, [provider(mlx, "LM Studio", "qwen-coder")]],
                [readOnly, [provider(mlx, "Read-only MLX", "qwen-coder")]],
              ])
            }
            projectProviderEnabled={(instanceId) => instanceId !== mlx}
            remoteProjects={
              new Map([
                [peer, peerProject],
                [readOnly, peerProject],
              ])
            }
            remoteProviderEnabled={() => true}
            onCancel={vi.fn()}
            onExecute={onExecute}
          />
        </DialogPopup>
      </Dialog>,
      { router: false },
    );
    const approve = screen.getByRole("button", { name: "Approve and run" });
    await expect.element(approve).toBeDisabled();

    await userEvent.click(screen.getByRole("combobox", { name: "Local model" }));
    await expect.element(page.getByRole("option", { name: "Codex · gpt" })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("option", { name: "Disabled local provider · disabled-model" }))
      .not.toBeInTheDocument();
    await userEvent.click(page.getByRole("option", { name: "Ollama · qwen-coder" }));
    await expect.element(approve).toBeEnabled();

    await userEvent.click(screen.getByRole("combobox", { name: "Execution machine" }));
    await expect
      .element(page.getByRole("option", { name: "Read-only Mac" }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("option", { name: "No matching project" }))
      .not.toBeInTheDocument();
    await vi.waitFor(() => expect(page.getByRole("option").elements()).toHaveLength(2));
    await userEvent.click(page.getByRole("option", { name: "Studio Mac" }));
    await expect.element(approve).toBeDisabled();
    await userEvent.click(screen.getByRole("combobox", { name: "Local model" }));
    await userEvent.click(page.getByRole("option", { name: "MLX-LM · qwen-coder" }));
    await userEvent.click(approve);
    expect(onExecute).toHaveBeenCalledExactlyOnceWith({
      environmentId: peer,
      projectId: peerProject,
      providerInstanceId: mlx,
      model: "qwen-coder",
    });
  });
});
