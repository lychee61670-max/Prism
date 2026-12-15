import {
  EnvironmentId,
  managedCapabilityDenial,
  type AdvertisedEndpoint,
  type ManagedPolicySummary,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { AuthorizedClientsHeaderAction, PairingClientsList } from "./AuthorizedClientsSettings";

const localId = EnvironmentId.make("local");
const serviceId = EnvironmentId.make("service");

const state = vi.hoisted(() => ({
  primaryEnvironmentId: null as string | null,
  policies: new Map<string, unknown>(),
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: (() => state.primaryEnvironmentId) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() =>
    new Map(
      [...state.policies].map(([environmentId, managedPolicy]) => [
        environmentId,
        { managedPolicy },
      ]),
    )) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => vi.fn()) as never,
}));

const remoteClientsOff: ManagedPolicySummary = {
  organization: "Example Corp",
  lockedSettings: [],
  limits: { clients: ["desktop"] },
};

function setup(policies: ReadonlyArray<readonly [EnvironmentId, ManagedPolicySummary]>) {
  state.primaryEnvironmentId = localId;
  state.policies = new Map(policies);
}

const renderHeader = (environmentId: EnvironmentId) =>
  render(
    <AuthorizedClientsHeaderAction
      environmentId={environmentId}
      onPairingLinkCreated={() => {}}
      clientSessions={null}
      isRevokingOtherClients={false}
      onRevokeOtherClients={() => {}}
      delegatableScopes={[]}
    />,
  );

describe("AuthorizedClientsHeaderAction", () => {
  const denial = managedCapabilityDenial(remoteClientsOff, "remoteClients")!;

  it("follows the selected service's policy, not the primary's", async () => {
    setup([[serviceId, remoteClientsOff]]);
    await using screen = await renderHeader(serviceId);

    await expect.element(screen.getByRole("group", { name: denial })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Create link" })).toBeDisabled();
  });

  it("leaves pairing open on an unmanaged service when the primary is managed", async () => {
    setup([[localId, remoteClientsOff]]);
    await using screen = await renderHeader(serviceId);

    await expect.element(screen.getByRole("button", { name: "Create link" })).toBeEnabled();
    expect(screen.getByRole("group", { name: denial }).query()).toBeNull();
  });
});

it("describes pairing endpoints and updates the shared URL on keyboard selection", async () => {
  const endpoint = (
    id: string,
    label: string,
    reachability: "private-network" | "public",
  ): AdvertisedEndpoint => ({
    id,
    label,
    provider: { id: "manual", label: "Manual", kind: "manual", isAddon: false },
    httpBaseUrl: `https://${id}.example.test`,
    wsBaseUrl: `wss://${id}.example.test`,
    reachability,
    compatibility: {
      hostedHttpsApp: reachability === "public" ? "compatible" : "requires-configuration",
      desktopApp: "compatible",
    },
    source: "user",
    status: "available",
  });
  await using screen = await render(
    <PairingClientsList
      servedByEnvironment
      endpointUrl={null}
      endpoints={[
        endpoint("first", "First", "private-network"),
        endpoint("second", "Second", "public"),
      ]}
      defaultEndpointKey={null}
      isLoading={false}
      pairingLinks={[
        {
          id: "pairing",
          subject: "client",
          scopes: [],
          createdAt: "2026-01-01T00:00:00Z",
          expiresAt: "2099-01-01T00:00:00Z",
        },
      ]}
      createdPairingCredentials={new Map([["pairing", "test-credential"]])}
      sharedPairingLinkId="pairing"
      clientSessions={[]}
      revokingPairingLinkId={null}
      revokingClientSessionId={null}
      onRevokePairingLink={() => {}}
      onRevokeClientSession={() => {}}
      canRevoke={false}
    />,
  );
  const first = screen.getByRole("radio", { name: "First" });
  const second = screen.getByRole("radio", { name: "Second" });
  await expect.element(first).toHaveAccessibleDescription("Devices on your private network");
  await expect
    .element(second)
    .toHaveAccessibleDescription("Opens the hosted app, no install needed");
  await first.click();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(second).toBeChecked();
  await expect.element(screen.getByText(/second\.example\.test.*test-credential/)).toBeVisible();
});
