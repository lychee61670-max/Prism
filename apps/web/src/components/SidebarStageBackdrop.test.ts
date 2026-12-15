import { describe, expect, it } from "vite-plus/test";

import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
} from "./SidebarStageBackdrop";

describe("sidebar artwork across release channels", () => {
  it.each(["Dev", "Beta", "Latest", ""])("%s keeps the default blueprint", (stageLabel) => {
    expect(resolveSidebarStageBackdropVariant(stageLabel)).toBe("dev");
    expect(resolveSidebarStageBackdropVariant(stageLabel, "none")).toBeNull();
    expect(resolveSidebarStageBackdropVariant(stageLabel, "pill")).toBeNull();
    expect(resolveSidebarStageBackdropVariant(stageLabel, "nightly-artwork")).toBe("nightly");
  });

  it("keeps Nightly artwork and explicit preferences without labeling releases as Dev", () => {
    expect(resolveSidebarStageBackdropVariant("Nightly")).toBe("nightly");
    expect(resolveSidebarStageBackdropVariant("Nightly", "dev-artwork")).toBe("dev");
    expect(resolveEnvironmentIdentificationPillLabel("Latest")).toBe("Latest");
    expect(resolveEnvironmentIdentificationPillLabel("Beta")).toBe("Beta");
  });

  it.each(["Dev", "Nightly", "Beta", "Latest"])(
    "%s has a label when Version pill is selected",
    (stageLabel) => {
      expect(resolveSidebarStageBackdropVariant(stageLabel, "pill")).toBeNull();
      expect(resolveEnvironmentIdentificationPillLabel(` ${stageLabel.toLowerCase()} `)).toBe(
        stageLabel,
      );
    },
  );
});
