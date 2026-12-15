import type { ServerProvider } from "@t3tools/contracts";
import { formatAccountBalances, remainingPercent } from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { useEnvironmentProviders } from "../../state/environments";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "./providerDriverMeta";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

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
              <div className="flex items-center gap-2">
                <div
                  className="shrink-0"
                  role="meter"
                  aria-label={label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={remaining}
                  aria-valuetext={valueText}
                >
                  <svg aria-hidden viewBox="0 0 32 32" className="size-8 -rotate-90" fill="none">
                    <circle
                      cx="16"
                      cy="16"
                      r="13"
                      strokeWidth="2.5"
                      className="stroke-foreground/15"
                    />
                    {remaining > 0 ? (
                      <circle
                        data-testid="quota-arc"
                        cx="16"
                        cy="16"
                        r="13"
                        pathLength="100"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeDasharray={`${remaining} 100`}
                        className="stroke-foreground/50"
                      />
                    ) : null}
                  </svg>
                </div>
                <span aria-hidden className="text-sm font-medium tabular-nums">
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
  function providerName(provider: ServerProvider): string {
    const displayName = provider.displayName?.trim();
    if (provider.driver === "local" && (!displayName || displayName === "Local Models")) {
      return gt("Local Models");
    }
    return displayName || providerClients.get(provider.driver)?.label || provider.driver;
  }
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
