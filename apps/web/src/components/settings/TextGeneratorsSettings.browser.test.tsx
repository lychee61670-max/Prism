import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";

import { render } from "../../../test/render";
import { TextGeneratorsSettings } from "./TextGeneratorsSettings";

vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => ({ textGenerators: {} })) as never,
}));

it("shows the endpoint field only for a custom text generator service", async () => {
  await using screen = await render(
    <TextGeneratorsSettings
      environmentId={EnvironmentId.make("local")}
      environmentLabel="Local"
      providers={[]}
      readOnly={false}
    />,
  );
  await screen.getByRole("button", { name: "Add generator" }).click();
  const service = page.getByRole("combobox", { name: "Service" });
  const endpoint = page.getByRole("textbox", { name: "Base URL" });
  await expect.element(service).toHaveTextContent("OpenAI");
  await expect.element(endpoint).not.toBeInTheDocument();

  await service.click();
  await page.getByRole("option", { name: "Custom" }).click();
  await expect.element(endpoint).toBeVisible();

  await service.click();
  await page.getByRole("option", { name: "Anthropic" }).click();
  await expect.element(service).toHaveTextContent("Anthropic");
  await expect.element(endpoint).not.toBeInTheDocument();
});
