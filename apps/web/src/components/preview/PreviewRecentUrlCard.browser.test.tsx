import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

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
