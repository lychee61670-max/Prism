import { useGT, useLocale } from "gt-react";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { summarizeConversationUsage } from "./ConversationUsage.logic";

export function ConversationUsage({
  projection,
  context,
  hasMoreHistory,
}: {
  readonly projection: Pick<ThreadStructure, "runs" | "nodes" | "providerTurns">;
  readonly context: ContextWindowSnapshot | null;
  readonly hasMoreHistory: boolean;
}) {
  const gt = useGT();
  const locale = useLocale();
  const usage = summarizeConversationUsage(projection);
  const unknown = gt("Not reported");
  const percent = context?.usedPercentage != null ? Math.round(context.usedPercentage) : null;
  const contextValue =
    context === null
      ? unknown
      : context.maxTokens != null && context.maxTokens > 0
        ? `${formatContextWindowTokens(context.usedTokens)} / ${formatContextWindowTokens(context.maxTokens)}${percent !== null ? ` (${percent}%)` : ""}`
        : formatContextWindowTokens(context.usedTokens);
  const partial = usage.partial || hasMoreHistory;
  const tokens =
    usage.totalTokens === null
      ? unknown
      : `${partial ? "≥" : ""}${usage.totalTokens.toLocaleString(locale)}`;
  const turns = `${hasMoreHistory ? "≥" : ""}${usage.turns.toLocaleString(locale)}`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={<div tabIndex={0} />}
        className="mx-2 mb-0.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 rounded px-1 pt-0 pb-1 text-center text-2xs leading-tight text-muted-foreground/75 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span>{gt("Context: {value}", { value: contextValue })}</span>
        <span className="tabular-nums">{gt("Tokens: {value}", { value: tokens })}</span>
        <span className="tabular-nums">{gt("Turns: {count}", { count: turns })}</span>
        {hasMoreHistory ? <span>{gt("Loaded history only")}</span> : null}
      </TooltipTrigger>
      <TooltipPopup side="top">
        <div className="max-w-xs space-y-1">
          <p>
            {gt(
              "Context is the current model's reported memory usage. Token totals count reported model work across this conversation; cached input is already included.",
            )}
          </p>
          {usage.totalTokens !== null ? (
            <p>
              {gt("Input: {input} · Output: {output} · Cache reads: {cached} · Other: {other}", {
                input: usage.inputTokens?.toLocaleString(locale) ?? unknown,
                output: usage.outputTokens?.toLocaleString(locale) ?? unknown,
                cached: usage.cachedInputTokens?.toLocaleString(locale) ?? unknown,
                other: usage.otherTokens.toLocaleString(locale),
              })}
            </p>
          ) : null}
          <p>
            {gt(
              "Turns count started requests, including interrupted or failed requests, and exclude queued or rewound requests.",
            )}
          </p>
          {partial ? (
            <p>
              {gt(
                "Some usage is unavailable or earlier history is not loaded. Totals are lower bounds, not billing figures.",
              )}
            </p>
          ) : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
