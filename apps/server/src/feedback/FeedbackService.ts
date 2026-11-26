import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type { ThreadId } from "@t3tools/contracts";
import {
  FeedbackOffError,
  type FeedbackInput,
  type FeedbackReport,
  type FeedbackSource,
} from "./FeedbackReport.ts";

export interface FeedbackCaller {
  readonly source: FeedbackSource;
  readonly threadId?: ThreadId;
}

export class FeedbackService extends Context.Service<
  FeedbackService,
  {
    readonly submit: (
      input: FeedbackInput,
      caller: FeedbackCaller,
    ) => Effect.Effect<FeedbackReport, FeedbackOffError>;
  }
>()("t3/feedback/FeedbackService") {}

// Keep old CLI/RPC clients compatible without building or sending upstream feedback reports.
export const layer = (_mcpToolNames: () => ReadonlyArray<string>) =>
  Layer.succeed(FeedbackService, {
    submit: Effect.fn("FeedbackService.submit")(() => Effect.fail(new FeedbackOffError({}))),
  });
