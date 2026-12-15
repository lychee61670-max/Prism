import { AntigravityDriver, type AntigravityDriverEnv } from "./Drivers/AntigravityDriver.ts";
import { CodexDriver, type CodexDriverEnv } from "./Drivers/CodexDriver.ts";
import { LocalModelsDriver, type LocalModelsDriverEnv } from "./Drivers/LocalModelsDriver.ts";
import { DeepSeekDriver, type DeepSeekDriverEnv } from "@t3tools/provider-deepseek/server";
import type {
  AnyProviderDriver,
  ProviderUsageReaderEnv,
} from "@t3tools/provider-core/server/driver";

export type BuiltInDriversEnv =
  | AntigravityDriverEnv
  | CodexDriverEnv
  | DeepSeekDriverEnv
  | LocalModelsDriverEnv;

export const BUILT_IN_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  CodexDriver,
  AntigravityDriver,
  DeepSeekDriver,
  LocalModelsDriver,
];

export type BuiltInUsageReadersEnv =
  | ProviderUsageReaderEnv<typeof CodexDriver>
  | ProviderUsageReaderEnv<typeof AntigravityDriver>;

/** Order matters: aggregation keeps the first duplicate record. */
export const BUILT_IN_USAGE_DRIVERS: ReadonlyArray<
  AnyProviderDriver<BuiltInDriversEnv, BuiltInUsageReadersEnv>
> = [CodexDriver, AntigravityDriver];
