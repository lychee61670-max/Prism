import { LocalModelsSettings } from "@t3tools/contracts";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";

import { render } from "../../../test/render";
import { ProviderSettingsForm } from "./ProviderSettingsForm";

function LocalModelsForm() {
  const [value, setValue] = useState<Record<string, unknown> | undefined>();
  return (
    <ProviderSettingsForm
      definition={{ settingsSchema: LocalModelsSettings }}
      value={value}
      idPrefix="local-models"
      variant="settings"
      onChange={setValue}
    />
  );
}

it("applies local model presets and keeps the endpoint editable and clearable", async () => {
  await using screen = await render(<LocalModelsForm />);
  const service = screen.getByRole("combobox", { name: "Service" });
  const endpoint = screen.getByRole("textbox", { name: "Local model endpoint" });
  const format = screen.getByRole("combobox", { name: "Local model API format" });

  await service.click();
  await expect.element(page.getByRole("option", { name: "Ollama" })).toBeVisible();
  await expect.element(page.getByRole("option", { name: "LM Studio" })).toBeVisible();
  await page.getByRole("option", { name: "MLX-LM" }).click();
  await expect.element(service).toHaveTextContent("MLX-LM");
  await expect.element(endpoint).toHaveValue("http://127.0.0.1:8080/v1");
  await expect.element(format).toHaveTextContent("Chat Completions (/v1/chat/completions)");

  await userEvent.fill(endpoint, "http://localhost:5555/v1");
  await userEvent.keyboard("{Enter}");
  await expect.element(endpoint).toHaveValue("http://localhost:5555/v1");
  await expect.element(service).toHaveTextContent("Custom");

  await screen.getByRole("button", { name: "Clear Local model endpoint" }).click();
  await expect.element(endpoint).toHaveValue("");
  await expect.element(service).toHaveTextContent("Default");
  await expect.element(format).toHaveTextContent("Chat Completions (/v1/chat/completions)");
});
