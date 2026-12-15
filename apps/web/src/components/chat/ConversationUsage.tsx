import { useGT, useLocale } from "gt-react";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { summarizeConversationUsage } from "./ConversationUsage.logic";

const CONTEXT_RING_RADIUS = 6.5;
const CONTEXT_RING_CIRCUMFERENCE = 2 * Math.PI * CONTEXT_RING_RADIUS;

function ContextUsageRing({ percent }: { readonly percent: number | null }) {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const strokeOffset = CONTEXT_RING_CIRCUMFERENCE * (1 - clamped / 100);
  const toneClassName =
    percent === null
      ? "text-muted-foreground/70"
      : clamped >= 90
        ? "text-destructive"
        : clamped >= 80
          ? "text-warning"
          : "text-foreground/80";

  return (
    <svg
      aria-hidden="true"
      className={`size-4 shrink-0 -rotate-90 ${toneClassName}`}
      viewBox="0 0 18 18"
    >
      <circle
        cx="9"
        cy="9"
        r={CONTEXT_RING_RADIUS}
        fill="none"
        className="stroke-current/22"
        strokeWidth="2"
      />
      {clamped > 0 ? (
        <circle
          cx="9"
          cy="9"
          r={CONTEXT_RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeDasharray={CONTEXT_RING_CIRCUMFERENCE}
          strokeDashoffset={strokeOffset}
          strokeLinecap="round"
          strokeWidth="2"
          className="transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none"
        />
      ) : null}
    </svg>
  );
}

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
  const percent =
    context?.usedPercentage != null
      ? Math.round(Math.max(0, Math.min(100, context.usedPercentage)))
      : null;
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
        render={
          <button type="button" aria-label={gt("Context: {value}", { value: contextValue })} />
        }
        className="inline-flex size-7 shrink-0 cursor-default items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ContextUsageRing percent={percent} />
      </TooltipTrigger>
      <TooltipPopup side="top" align="end">
        <div className="min-w-48 max-w-xs space-y-1.5 py-0.5 text-xs">
          <div className="space-y-1 tabular-nums">
            <p className="font-medium text-foreground">
              {gt("Context: {value}", { value: contextValue })}
            </p>
            <p>{gt("Tokens: {value}", { value: tokens })}</p>
            <p>{gt("Turns: {count}", { count: turns })}</p>
            {hasMoreHistory ? (
              <p className="text-muted-foreground">{gt("Loaded history only")}</p>
            ) : null}
          </div>
          {usage.totalTokens !== null ? (
            <p className="border-t border-border/60 pt-1 text-2xs text-muted-foreground tabular-nums">
              {gt("Input: {input} · Output: {output} · Cache reads: {cached} · Other: {other}", {
                input: usage.inputTokens?.toLocaleString(locale) ?? unknown,
                output: usage.outputTokens?.toLocaleString(locale) ?? unknown,
                cached: usage.cachedInputTokens?.toLocaleString(locale) ?? unknown,
                other: usage.otherTokens.toLocaleString(locale),
              })}
            </p>
          ) : null}
          {partial ? (
            <p className="text-2xs text-muted-foreground">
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
