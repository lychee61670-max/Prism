import { useGT, useLocale } from "gt-react";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { summarizeConversationUsage } from "./ConversationUsage.logic";

const CONTEXT_RING_RADIUS = 5.5;
const CONTEXT_RING_CIRCUMFERENCE = 2 * Math.PI * CONTEXT_RING_RADIUS;

function ContextUsageRing({ percent }: { readonly percent: number | null }) {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const strokeOffset = CONTEXT_RING_CIRCUMFERENCE * (1 - clamped / 100);
  const toneClassName =
    percent === null
      ? "text-muted-foreground/75"
      : clamped >= 90
        ? "text-destructive"
        : clamped >= 80
          ? "text-warning"
          : "text-foreground/75";

  return (
    <svg
      aria-hidden="true"
      className={`size-3.5 shrink-0 -rotate-90 ${toneClassName}`}
      viewBox="0 0 16 16"
    >
      <circle
        cx="8"
        cy="8"
        r={CONTEXT_RING_RADIUS}
        fill="none"
        className="stroke-current/20"
        strokeWidth="1.75"
      />
      {clamped > 0 ? (
        <circle
          cx="8"
          cy="8"
          r={CONTEXT_RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeDasharray={CONTEXT_RING_CIRCUMFERENCE}
          strokeDashoffset={strokeOffset}
          strokeLinecap="round"
          strokeWidth="1.75"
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
  const contextSummary =
    percent !== null
      ? `${percent}%`
      : context !== null
        ? formatContextWindowTokens(context.usedTokens)
        : unknown;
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
        <span className="inline-flex items-center gap-1 tabular-nums">
          <span className="sr-only">{gt("Context: {value}", { value: contextValue })}</span>
          <ContextUsageRing percent={percent} />
          <span aria-hidden="true">{gt("Context", { $context: "context window row label" })}</span>
          <span aria-hidden="true">{contextSummary}</span>
        </span>
        <span className="tabular-nums">{gt("Tokens: {value}", { value: tokens })}</span>
        <span className="tabular-nums">{gt("Turns: {count}", { count: turns })}</span>
        {hasMoreHistory ? <span>{gt("Loaded history only")}</span> : null}
      </TooltipTrigger>
      <TooltipPopup side="top">
        <div className="max-w-xs space-y-1">
          <p className="font-medium text-foreground">
            {gt("Context: {value}", { value: contextValue })}
          </p>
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
