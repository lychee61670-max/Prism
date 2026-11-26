import { expect, it } from "@effect/vitest";
import { DEFAULT_SERVER_SETTINGS, type AgentFeedbackMode } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Settings from "../serverSettings.ts";
import * as Feedback from "./FeedbackService.ts";

it.effect("refuses automatic and requested upstream feedback regardless of saved mode", () =>
  Effect.gen(function* () {
    for (const mode of ["off", "on-request", "auto"] satisfies AgentFeedbackMode[]) {
      yield* Effect.gen(function* () {
        const feedback = yield* Feedback.FeedbackService;
        for (const source of ["cli", "mcp"] as const) {
          for (const userRequested of [false, true]) {
            const error = yield* feedback
              .submit(
                {
                  kind: "bug",
                  subject: "general",
                  expected: "Expected",
                  actual: "Actual",
                  workaround: "",
                  userRequested,
                  turns: 1,
                },
                { source },
              )
              .pipe(Effect.flip);
            expect(error._tag).toBe("FeedbackOffError");
          }
        }
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Feedback.layer(() => []),
            Layer.mock(Settings.ServerSettingsService)({
              getSettings: Effect.succeed({
                ...DEFAULT_SERVER_SETTINGS,
                agentFeedback: { mode },
              }),
            }),
          ),
        ),
      );
    }
  }),
);
