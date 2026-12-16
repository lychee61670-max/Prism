import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { AppearanceSettingsPanel } from "./AppearanceSettingsPanel";
import { SettingsScopeProvider } from "./SettingsScopeContext";

it("changes each appearance slider by keyboard and restores its default", async () => {
  await using _screen = await render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <AppearanceSettingsPanel />
    </SettingsScopeProvider>,
  );
  const heading = page.getByRole("heading", { name: "Interface", exact: true });
  await page
    .elementLocator(heading.element().closest("section")!)
    .getByRole("button", { name: "Advanced", exact: true })
    .click();

  for (const { name, step, reset, defaultValue, unit } of [
    {
      name: "Contrast",
      step: 5,
      reset: "Reset contrast to default",
      defaultValue: DEFAULT_UNIFIED_SETTINGS.appearanceContrast,
      unit: "%",
    },
    {
      name: "Glass opacity",
      step: 5,
      reset: "Reset glass opacity to default",
      defaultValue: DEFAULT_UNIFIED_SETTINGS.glassOpacity,
      unit: "%",
    },
    {
      name: "Panel animation duration",
      step: 25,
      reset: "Reset panel animations to default",
      defaultValue: DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs,
      unit: " ms",
    },
  ]) {
    const slider = page.getByRole("slider", { name, exact: true });
    const input = slider.element() as HTMLInputElement;
    const value = Number(input.min) + step;
    input.focus();
    await userEvent.keyboard("{Home}{ArrowRight}");
    await expect.element(slider).toHaveValue(String(value));
    const output = document.querySelector(`output[for="${input.id}"]`);
    expect(output?.textContent).toBe(`${value}${unit}`);

    await page.getByRole("button", { name: reset }).click();
    await expect.element(slider).toHaveValue(String(defaultValue));
  }
});
