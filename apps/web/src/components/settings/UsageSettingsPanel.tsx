import type { ServerProvider } from "@t3tools/contracts";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import { formatAccountBalances, remainingPercent } from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { useEnvironmentProviders } from "../../state/environments";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { barColor, UsageQuotaTrack } from "../usage/UsageQuotaTrack";
import { providerClients } from "./providerDriverMeta";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

function providerName(provider: ServerProvider): string {
  return (
    provider.displayName?.trim() || providerClients.get(provider.driver)?.label || provider.driver
  );
}

function ProviderUsageRows({ provider }: { readonly provider: ServerProvider }) {
  const { driver, usageLimits: limits } = provider;
  const gt = useGT();
  const m = useMessages();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const notice = limits
    ? limitsNotice(limits, m)
    : driver === "local"
      ? gt("Local models do not have an account quota.")
      : gt("Usage data unavailable.");
  if (notice || !limits) return <SettingsRow title={notice} />;

  const color = normalizeProviderAccentColor(provider.accentColor) ?? barColor(driver);
  return (
    <>
      {limits.windows.map((window) => {
        const label =
          driver === "codex" && window.kind === "session" && window.windowDurationMins === 300
            ? gt("5-hour quota")
            : driver === "codex" && window.kind === "weekly"
              ? gt("Weekly quota")
              : window.label;
        const remaining = remainingPercent(window);
        const valueText = gt("{remaining}% left", { remaining });
        return (
          <SettingsRow
            key={window.id}
            title={label}
            description={
              window.resetsAt && Date.parse(window.resetsAt) > now
                ? gt("Resets {resetsAt}", {
                    resetsAt: formatUpcomingTimestamp(
                      window.resetsAt,
                      timestampFormat,
                      now,
                      undefined,
                      m,
                    ),
                  })
                : undefined
            }
            control={
              <div className="flex w-full items-center gap-3">
                <div
                  className="w-40 min-w-0"
                  role="meter"
                  aria-label={label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={remaining}
                  aria-valuetext={valueText}
                >
                  <UsageQuotaTrack remaining={remaining} color={color} />
                </div>
                <span
                  aria-hidden
                  className="min-w-[5rem] shrink-0 text-end text-sm font-medium tabular-nums"
                >
                  {valueText}
                </span>
              </div>
            }
          />
        );
      })}
      {limits.balances ? (
        <SettingsRow
          title={gt("Account balance")}
          control={
            <span className="text-sm font-medium tabular-nums">
              {formatAccountBalances(limits.balances)}
            </span>
          }
        />
      ) : null}
    </>
  );
}

export function UsageSettingsPanel() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { environment } = useSettingsScope();
  const providersByEnvironment = useEnvironmentProviders();
  const providers = (
    environment ? (providersByEnvironment.get(environment.environmentId) ?? []) : []
  ).filter(
    (provider) =>
      provider.enabled &&
      (provider.usageLimits ||
        provider.driver === "codex" ||
        provider.driver === "deepseek" ||
        provider.driver === "antigravity" ||
        provider.driver === "local"),
  );
  const labels = new Map<string, number>();
  for (const provider of providers) {
    const name = providerName(provider);
    labels.set(name, (labels.get(name) ?? 0) + 1);
  }

  return (
    <SettingsPageContainer>
      {providers.length === 0 ? (
        <SettingsSection {...setting("provider-usage")} hideTitle>
          <SettingsRow title={gt("No providers reporting usage for this environment.")} />
        </SettingsSection>
      ) : (
        providers.map((provider, index) => {
          const name = providerName(provider);
          return (
            <SettingsSection
              key={provider.instanceId}
              id={index === 0 ? setting("provider-usage").id : undefined}
              title={(labels.get(name) ?? 0) > 1 ? `${name} · ${provider.instanceId}` : name}
              icon={
                <ProviderInstanceIcon
                  driverKind={provider.driver}
                  displayName={name}
                  accentColor={provider.accentColor}
                  className="size-5"
                  iconClassName="size-4"
                />
              }
            >
              <ProviderUsageRows provider={provider} />
            </SettingsSection>
          );
        })
      )}
    </SettingsPageContainer>
  );
}
