import { assert, it } from "@effect/vitest";
import { DEFAULT_CONTEXT_LIMIT_HANDOFF_PERCENT } from "@t3tools/contracts/settings";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";

import { defaultContextLimitThreshold } from "./ContextLimit.ts";

it.effect.each([
  { current: "70", legacy: "80", expected: 70 },
  { current: "0", legacy: "80", expected: 0 },
  { legacy: "80", expected: 80 },
  { current: "invalid", legacy: "80", expected: DEFAULT_CONTEXT_LIMIT_HANDOFF_PERCENT },
  { expected: DEFAULT_CONTEXT_LIMIT_HANDOFF_PERCENT },
])(
  "resolves the context handoff threshold from $current and $legacy",
  ({ current, legacy, expected }) =>
    Effect.gen(function* () {
      const threshold = yield* defaultContextLimitThreshold.pipe(
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromEnv({
              env: {
                ...(current === undefined ? {} : { RELAY_CONTEXT_LIMIT_HANDOFF_PERCENT: current }),
                ...(legacy === undefined ? {} : { T3CODE_CONTEXT_LIMIT_HANDOFF_PERCENT: legacy }),
              },
            }),
          ),
        ),
      );
      assert.equal(threshold, expected);
    }),
);
