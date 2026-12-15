import { describe, expect, it } from "vite-plus/test";

import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-sc/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "~/index.css";
import {
  applyAppearanceFontVariables,
  DEFAULT_CODE_FONT_STACK,
  DEFAULT_SANS_FONT_STACK,
  resolveDefaultFamilyLabel,
} from "./appearanceFonts";

function renderedFontSize(style: (probe: HTMLElement) => void): string {
  const probe = document.createElement("div");
  style(probe);
  document.body.append(probe);
  try {
    return getComputedStyle(probe).fontSize;
  } finally {
    probe.remove();
  }
}

const composerFontSize = () =>
  renderedFontSize((probe) => {
    // The composer editor's own size class.
    probe.className = "text-(length:--font-size-prompt,var(--text-sm))";
  });

const touchComposerFontSize = () =>
  renderedFontSize((probe) => {
    probe.style.fontSize = "var(--font-size-prompt-touch)";
  });

describe("applyAppearanceFontVariables", () => {
  it("labels a declared web font before its first glyph has loaded", () => {
    const face = new FontFace("Pending Label Test", "url(data:font/woff2;base64,d09GMg==)");
    document.fonts.add(face);
    try {
      expect(face.status).toBe("unloaded");
      expect(resolveDefaultFamilyLabel('"Pending Label Test", sans-serif')).toBe(
        "Pending Label Test",
      );
      expect(resolveDefaultFamilyLabel(DEFAULT_CODE_FONT_STACK)).toBe("JetBrains Mono Variable");
    } finally {
      document.fonts.delete(face);
    }
  });

  it("loads bundled Latin, Chinese and code fonts without relying on installed system fonts", async () => {
    for (const [family, text] of [
      ["Inter Variable", "Relay"],
      ["Noto Sans SC Variable", "蓝图设置新建对话"],
      ["JetBrains Mono Variable", "const relay = 1;"],
    ]) {
      const faces = await document.fonts.load(`14px "${family}"`, text);
      expect(faces.length).toBeGreaterThan(0);
      expect(faces.every((face) => face.status === "loaded")).toBe(true);
    }
    const rootStyle = getComputedStyle(document.documentElement);
    expect(rootStyle.getPropertyValue("--font-sans").replace(/\s+/g, " ").trim()).toBe(
      DEFAULT_SANS_FONT_STACK,
    );
    expect(rootStyle.getPropertyValue("--font-mono").replace(/\s+/g, " ").trim()).toBe(
      DEFAULT_CODE_FONT_STACK,
    );
  });

  it("sizes the composer from the interface size until fonts are set separately", () => {
    const root = document.documentElement;
    const style = root.getAttribute("style");
    const preferences = {
      sans: "",
      code: "",
      composer: "",
      sizeInterface: 20,
      sizePrompt: 14,
      sizeCode: 13,
      smoothing: true,
    };
    try {
      applyAppearanceFontVariables(root, { ...preferences, separate: false });
      expect(composerFontSize()).toBe("17.5px");
      expect(touchComposerFontSize()).toBe("17.5px");

      applyAppearanceFontVariables(root, { ...preferences, separate: true });
      expect(composerFontSize()).toBe("14px");
      // iOS zooms into inputs under 16px.
      expect(touchComposerFontSize()).toBe("16px");
    } finally {
      if (style === null) root.removeAttribute("style");
      else root.setAttribute("style", style);
    }
  });

  it("widens the numbered-list gutter only when the interface font's marker would clip", async () => {
    await document.fonts.load('14px "JetBrains Mono Variable"', "0. ");
    const root = document.documentElement;
    const style = root.getAttribute("style");
    const gutter = (sans: string) => {
      applyAppearanceFontVariables(root, {
        sans,
        code: "",
        composer: "",
        sizeInterface: 16,
        sizePrompt: 14,
        sizeCode: 13,
        smoothing: true,
        separate: false,
      });
      const markdown = document.createElement("div");
      markdown.className = "chat-markdown";
      markdown.style.fontSize = "14px";
      const list = document.createElement("ol");
      markdown.append(list);
      document.body.append(markdown);
      try {
        return Number.parseFloat(getComputedStyle(list).paddingInlineStart);
      } finally {
        markdown.remove();
      }
    };
    try {
      // Use the bundled face: system monospace metrics vary across operating systems.
      expect(gutter("JetBrains Mono Variable")).toBeGreaterThan(20);
      expect(gutter("sans-serif")).toBe(20);
    } finally {
      if (style === null) root.removeAttribute("style");
      else root.setAttribute("style", style);
    }
  });
});
