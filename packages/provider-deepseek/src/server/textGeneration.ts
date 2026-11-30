import { TextGenerationError } from "@t3tools/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";

import * as TextGenerationOperations from "@t3tools/provider-core/server/textGenerationOperations";
import type { DeepSeekSettings } from "../settings.ts";
import { completeDeepSeekChat, resolveDeepSeekConnection } from "./client.ts";
import { DEFAULT_DEEPSEEK_MODEL } from "./models.ts";

const DEEPSEEK_TEXT_GENERATION_TIMEOUT = Duration.seconds(120);
const isTextGenerationError = Schema.is(TextGenerationError);

export const makeDeepSeekTextGeneration = Effect.fn("makeDeepSeekTextGeneration")(function* (
  settings: DeepSeekSettings,
  environment: NodeJS.ProcessEnv = process.env,
) {
  const httpClient = yield* HttpClient.HttpClient;

  const runDeepSeekJson: TextGenerationOperations.Runner = Effect.fn(
    "DeepSeekTextGeneration.runDeepSeekJson",
  )(
    function* (request) {
      const { operation, prompt, modelSelection } = request;
      const connection = resolveDeepSeekConnection(settings, environment);
      if (!connection.apiKey) {
        return yield* new TextGenerationError({
          operation,
          detail:
            "DeepSeek API key is not configured. Add an API key in provider settings or set DEEPSEEK_API_KEY.",
        });
      }

      const model =
        modelSelection.model && modelSelection.model !== "default"
          ? modelSelection.model
          : DEFAULT_DEEPSEEK_MODEL;

      const completion = yield* completeDeepSeekChat({
        connection,
        model,
        messages: [{ role: "user", content: prompt }],
      }).pipe(
        Effect.provideService(HttpClient.HttpClient, httpClient),
        Effect.mapError(
          (cause) =>
            new TextGenerationError({
              operation,
              detail: cause.detail,
              cause,
            }),
        ),
      );

      const text = completion.content.trim();
      if (!text) {
        return yield* new TextGenerationError({
          operation,
          detail:
            completion.finishReason === "length"
              ? "DeepSeek reached its output limit."
              : "DeepSeek returned empty output.",
        });
      }

      return yield* TextGenerationOperations.decodeJsonReply(request, "DeepSeek", text);
    },
    (effect, request) => {
      const { operation } = request;
      return effect.pipe(
        Effect.timeoutOption(DEEPSEEK_TEXT_GENERATION_TIMEOUT),
        Effect.flatMap(
          Option.match({
            onNone: () =>
              Effect.fail(
                new TextGenerationError({
                  operation,
                  detail: "DeepSeek request timed out.",
                }),
              ),
            onSome: (value) => Effect.succeed(value),
          }),
        ),
        Effect.mapError((cause) =>
          isTextGenerationError(cause)
            ? cause
            : new TextGenerationError({
                operation,
                detail: "DeepSeek text generation failed.",
                cause,
              }),
        ),
      );
    },
  );

  return TextGenerationOperations.fromRunner(
    "DeepSeekTextGeneration",
    TextGenerationOperations.withoutInvestigation("DeepSeek", runDeepSeekJson),
  );
});
