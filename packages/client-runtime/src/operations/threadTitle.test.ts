import { RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { mFallback } from "gt-i18n";

import { threadDisplayTitle, threadTitleTextFromPrompt } from "./threadTitle.ts";

describe("threadDisplayTitle", () => {
  const source = {
    type: "run",
    threadId: ThreadId.make("source"),
    runId: RunId.make("source-run"),
  } as const;

  it("collapses repeated automatic rollover suffixes before localizing", () => {
    const thread = {
      title: "本地执行 (continued) (continued)",
      forkedFrom: { ...source, contextLimit: true },
    };
    expect(threadDisplayTitle(thread)).toBe("本地执行 (continued)");
    expect(
      threadDisplayTitle(thread, (message) =>
        mFallback(message).replace(/ \(continued\)$/u, "（续）"),
      ),
    ).toBe("本地执行（续）");
    expect(threadDisplayTitle({ ...thread, forkedFrom: source })).toBe(thread.title);
  });

  it("preserves authored titles and ordinary forks", () => {
    const resolve = () => {
      throw new Error("Unexpected translation of an authored title");
    };
    expect(threadDisplayTitle({ title: "Title (continued)", forkedFrom: source }, resolve)).toBe(
      "Title (continued)",
    );
    expect(
      threadDisplayTitle(
        { title: "Renamed thread", forkedFrom: { ...source, contextLimit: true } },
        resolve,
      ),
    ).toBe("Renamed thread");
    expect(
      threadDisplayTitle({
        title: "Title (continued)",
        forkedFrom: { ...source, contextLimit: true },
      }),
    ).toBe("Title (continued)");
  });
});

describe("threadTitleTextFromPrompt", () => {
  it("names a mentioned model by its slug, without the reference syntax", () => {
    expect(threadTitleTextFromPrompt("Delegate to model:codex/gpt-6.1-sol and report back")).toBe(
      "Delegate to gpt-6.1-sol and report back",
    );
    expect(
      threadTitleTextFromPrompt("model:opencode/anthropic/opus, then model:codex/gpt-5.4."),
    ).toBe("anthropic/opus, then gpt-5.4.");
  });

  it("composes NFD macOS paths mentioned in the prompt", () => {
    expect(threadTitleTextFromPrompt("Read @\u1109\u1175\u110b\u1161\u11ab/a.txt")).toBe(
      "Read @\uc2dc\uc548/a.txt",
    );
  });
});
