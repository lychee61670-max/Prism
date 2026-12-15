import { AuthRelayConfigureScope, AuthRelayWriteScope } from "@t3tools/contracts";
import { mFallback } from "gt-i18n";
import { describe, expect, it } from "vite-plus/test";

import { AUTH_SCOPE_OPTIONS, sessionPermissionsUnavailableMessage } from "./authScopeOptions.ts";

describe("relay permissions", () => {
  it.each([AuthRelayWriteScope, AuthRelayConfigureScope])(
    "names the Relay tunnel in %s",
    (scope) => {
      const option = AUTH_SCOPE_OPTIONS.find((entry) => entry.scope === scope);
      expect(mFallback(option?.description ?? "")).toContain("the Relay tunnel");
    },
  );
});

describe("sessionPermissionsUnavailableMessage", () => {
  it("asks to connect when the environment is disconnected", () => {
    expect(
      sessionPermissionsUnavailableMessage({ connected: false, failed: true, rejected: true }),
    ).toContain("Connect to this environment");
  });

  it("reports rejection before failure since retrying will not help", () => {
    expect(
      sessionPermissionsUnavailableMessage({ connected: true, failed: true, rejected: true }),
    ).toContain("did not accept your session");
  });

  it("reports a retrying failure while connected", () => {
    expect(
      sessionPermissionsUnavailableMessage({ connected: true, failed: true, rejected: false }),
    ).toContain("Retrying automatically");
  });

  it("shows a pending message when the check has not failed", () => {
    expect(
      sessionPermissionsUnavailableMessage({ connected: true, failed: false, rejected: false }),
    ).toContain("Checking permissions");
  });
});
