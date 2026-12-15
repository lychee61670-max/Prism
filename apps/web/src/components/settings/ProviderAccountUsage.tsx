import type { ServerProvider } from "@t3tools/contracts";
import { formatAccountBalances, remainingPercent } from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { SettingsRow } from "./settingsLayout";

export function ProviderAccountUsage({
  driver,
  limits,
}: {
  readonly driver: ServerProvider["driver"];
  readonly limits: ServerProvider["usageLimits"];
}) {
  const gt = useGT();
  const m = useMessages();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  if (
    !limits &&
    driver !== "codex" &&
    driver !== "antigravity" &&
    driver !== "deepseek" &&
    driver !== "local"
  ) {
    return null;
  }
  const notice = limits
    ? limitsNotice(limits, m)
    : driver === "local"
      ? gt("Local models do not have an account quota.")
      : gt("Usage data unavailable.");
  return (
    <SettingsRow
      title={gt("Usage and balance")}
      status={
        notice || !limits ? (
          <span className="text-xs text-muted-foreground">{notice}</span>
        ) : (
          <dl className="flex flex-col gap-1 text-xs">
            {limits.windows.map((window) => (
              <div key={window.id} className="flex flex-wrap items-baseline gap-x-2">
                <dt className="text-muted-foreground">
                  {driver === "codex" &&
                  window.kind === "session" &&
                  window.windowDurationMins === 300
                    ? gt("5-hour quota")
                    : driver === "codex" && window.kind === "weekly"
                      ? gt("Weekly quota")
                      : window.label}
                </dt>
                <dd className="font-medium tabular-nums">
                  {gt("{remaining}% left", { remaining: remainingPercent(window) })}
                </dd>
                {window.resetsAt && Date.parse(window.resetsAt) > now ? (
                  <dd className="text-muted-foreground">
                    {gt("Resets {resetsAt}", {
                      resetsAt: formatUpcomingTimestamp(
                        window.resetsAt,
                        timestampFormat,
                        now,
                        undefined,
                        m,
                      ),
                    })}
                  </dd>
                ) : null}
              </div>
            ))}
            {limits.balances ? (
              <div className="flex flex-wrap items-baseline gap-x-2">
                <dt className="text-muted-foreground">{gt("Account balance")}</dt>
                <dd className="font-medium tabular-nums">
                  {formatAccountBalances(limits.balances)}
                </dd>
              </div>
            ) : null}
          </dl>
        )
      }
    />
  );
}
