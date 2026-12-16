import type { ServerProvider } from "@t3tools/contracts";

import { PROVIDER_PRESENTATION } from "./usageProviders";

export function barColor(driver: ServerProvider["driver"]): string {
  const presentation = Object.values(PROVIDER_PRESENTATION).find(
    (entry) => entry.driverKind === driver,
  );
  return presentation?.color ?? "var(--foreground)";
}

export function UsageQuotaTrack({
  remaining,
  color,
}: {
  readonly remaining: number;
  readonly color: string;
}) {
  return (
    <div aria-hidden className="relative h-3 overflow-hidden rounded-full bg-muted">
      {remaining > 0 ? (
        <div
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${remaining}%`, backgroundColor: color }}
        />
      ) : null}
    </div>
  );
}
