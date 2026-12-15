import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { PreviewRecentUrlCard } from "./PreviewRecentUrlCard";

it("lets keyboard users remove a recent URL without opening it", async () => {
  const onOpen = vi.fn();
  const onRemove = vi.fn();
  await using _screen = await render(
    <PreviewRecentUrlCard
      threadRef={{ environmentId: EnvironmentId.make("local"), threadId: ThreadId.make("test") }}
      entry={{ url: "https://example.com/", lastVisitedAt: 0 }}
      onOpen={onOpen}
      onRemove={onRemove}
    />,
    { router: false },
  );

  await userEvent.tab();
  await expect.element(page.getByRole("button", { name: /^example\.com/ })).toHaveFocus();
  await userEvent.tab();
  await expect
    .element(page.getByRole("button", { name: "Remove example.com from history" }))
    .toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(onRemove).toHaveBeenCalledOnce();
  expect(onOpen).not.toHaveBeenCalled();
});

it("truncates long URLs before the remove button's expanded touch target", async () => {
  const url = `https://example.com/${"long-path/".repeat(12)}`;
  const onOpen = vi.fn();
  const onRemove = vi.fn();
  await using _screen = await render(
    <div className="w-64">
      <PreviewRecentUrlCard
        threadRef={{ environmentId: EnvironmentId.make("local"), threadId: ThreadId.make("test") }}
        entry={{ url, lastVisitedAt: 0 }}
        onOpen={onOpen}
        onRemove={onRemove}
      />
    </div>,
    { router: false },
  );

  const session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  try {
    expect(window.matchMedia("(pointer: coarse)").matches).toBe(true);
    const label = page.getByText(url.slice("https://".length), { exact: true }).element();
    const { right, top, height } = label.getBoundingClientRect();
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);

    const hit = document.elementFromPoint(right - 1, top + height / 2);
    hit?.closest("button")?.click();
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onRemove).not.toHaveBeenCalled();
  } finally {
    await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  }
});
