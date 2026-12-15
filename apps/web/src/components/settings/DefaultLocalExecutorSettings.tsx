import { useGT } from "gt-react";
import { isDelegationTargetAvailable, localPlanModels } from "../chat/localPlanExecution";
import { useEnvironmentIdentities, useEnvironmentProviders } from "../../state/environments";
import { useDelegationPeerNames } from "../../state/peerLinks";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function DefaultLocalExecutorSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const executor = useScopedSettings((settings) => settings.defaultLocalExecutor);
  const mixed = useScopedSettingsMixed(["defaultLocalExecutor"]);
  const updateSettings = useUpdateScopedSettings();
  const providers = useEnvironmentProviders();
  const identities = useEnvironmentIdentities();
  const { connectedEnvironments } = useSettingsScope();
  const delegationPeers = useDelegationPeerNames(connectedEnvironments);
  const options = identities
    .filter(({ environmentId }) =>
      isDelegationTargetAvailable(environmentId, connectedEnvironments, delegationPeers),
    )
    .flatMap(({ environmentId, label }) =>
      localPlanModels(providers.get(environmentId) ?? []).map(
        ({ label: modelLabel, ...model }) => ({
          target: { environmentId, ...model },
          label: `${label} · ${modelLabel}`,
          value: JSON.stringify([environmentId, model.providerInstanceId, model.model]),
        }),
      ),
    );
  const selected =
    executor === null
      ? "off"
      : JSON.stringify([executor.environmentId, executor.providerInstanceId, executor.model]);
  const selectedAvailable = options.some((item) => item.value === selected);
  return (
    <SettingsSection title={gt("Automatic local execution")}>
      <SettingsRow
        {...setting("default-local-executor")}
        serverScoped
        settingKeys={["defaultLocalExecutor"]}
        description={gt(
          "After you confirm a plan, Codex or Antigravity delegates its steps to this machine and model, then reviews the results in your chat.",
        )}
        control={
          <Select
            value={mixed ? null : selected}
            onValueChange={(value) => {
              if (value === "off") updateSettings({ defaultLocalExecutor: null });
              const option = options.find((item) => item.value === value);
              if (option)
                updateSettings({
                  defaultLocalExecutor: { ...option.target, attempts: executor?.attempts ?? 1 },
                });
            }}
          >
            <SelectTrigger aria-label={gt("Default local executor")}>
              <SelectValue placeholder={gt("Select a local model")} />
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value="off">{gt("Off")}</SelectItem>
              {executor !== null && !selectedAvailable && (
                <SelectItem value={selected} disabled>
                  {gt("Configured model unavailable")}
                </SelectItem>
              )}
              {options.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      {executor !== null && !mixed && selectedAvailable && (
        <SettingsRow
          serverScoped
          settingKeys={["defaultLocalExecutor"]}
          title={gt("Attempts per step")}
          description={gt(
            "Multiple attempts use separate worktrees. You can request a different count in chat.",
          )}
          control={
            <Select
              value={String(executor.attempts)}
              onValueChange={(value) => {
                if (value !== null)
                  updateSettings({
                    defaultLocalExecutor: { ...executor, attempts: Number(value) },
                  });
              }}
            >
              <SelectTrigger aria-label={gt("Attempts per step")}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {Array.from({ length: 20 }, (_, i) => String(i + 1)).map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      )}
    </SettingsSection>
  );
}
