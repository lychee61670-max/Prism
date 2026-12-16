import type { ProviderDriverKind } from "@t3tools/contracts";
import { msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

export { providerClients } from "@t3tools/client-runtime/provider-clients";

export function providerSettingsDisplayName(
  driver: ProviderDriverKind,
  displayName: string | undefined,
  fallback: string,
  resolve: MessageResolver,
): string {
  const name = displayName?.trim();
  if (driver === "local" && (!name || name === "Local Models")) {
    return resolve(msg("Local Models"));
  }
  return name || fallback;
}
