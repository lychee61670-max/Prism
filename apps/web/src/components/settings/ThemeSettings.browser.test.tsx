import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { EMBER_THEME, GROVE_THEME } from "../../themePalette";
import { ThemeLibrary } from "./ThemeSettings";

it("selects collection themes for removal by card click and keyboard", async () => {
  const collection = { id: "test-collection", label: "Test collection" };
  await using _screen = await render(
    <ThemeLibrary
      theme="system"
      setTheme={() => true}
      appearanceMode="system"
      setAppearanceMode={() => true}
      customThemes={[
        { ...EMBER_THEME, id: "test-ember", label: "Test Ember", collection },
        { ...GROVE_THEME, id: "test-grove", label: "Test Grove", collection },
      ]}
      initialAppearance="light"
      refreshTheme={() => {}}
      isImportOpen={false}
      onImportOpenChange={() => {}}
      themeHalves={null}
      setThemeHalf={() => true}
    />,
  );

  await page.getByRole("button", { name: "Remove themes from Test collection" }).click();
  const dialog = page.getByRole("alertdialog");
  const ember = dialog.getByRole("checkbox", { name: "Test Ember" });
  const grove = dialog.getByRole("checkbox", { name: "Test Grove" });
  await expect.element(dialog.getByRole("button", { name: "Remove selected" })).toBeDisabled();

  await dialog.getByText("Test Ember", { exact: true }).click();
  await expect.element(ember).toBeChecked();
  await expect.element(dialog.getByRole("button", { name: "Remove selected (1)" })).toBeEnabled();

  await userEvent.tab();
  await expect.element(grove).toHaveFocus();
  await userEvent.keyboard(" ");
  await expect.element(grove).toBeChecked();
  await expect.element(dialog.getByRole("button", { name: "Remove selected (2)" })).toBeEnabled();
});
