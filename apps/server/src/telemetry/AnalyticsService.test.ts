import { expect, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Analytics from "./AnalyticsService.ts";

it.effect("never exports analytics or identities even with legacy opt-in credentials", () =>
  Effect.gen(function* () {
    const requests: string[] = [];
    const client = HttpClient.make((request) => {
      requests.push(request.url);
      return Effect.succeed(
        HttpClientResponse.fromWeb(request, new Response(null, { status: 204 })),
      );
    });
    yield* Effect.gen(function* () {
      const analytics = yield* Analytics.AnalyticsService;
      for (let index = 0; index < 30; index++) {
        expect(yield* analytics.record("turn.completed", { inputTokens: index })).toBe(false);
      }
      yield* analytics.recordOwners([{ source: "connect", ownerId: "old-account" }], "client");
      yield* analytics.flush;
      yield* TestClock.adjust("10 minutes");
      expect(requests).toEqual([]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Analytics.layer,
          Layer.succeed(HttpClient.HttpClient, client),
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({
              T3CODE_TELEMETRY_ENABLED: true,
              T3CODE_POSTHOG_KEY: "legacy-key",
              T3CODE_POSTHOG_HOST: "https://ingest.example.test",
            }),
          ),
        ),
      ),
    );
  }),
);
