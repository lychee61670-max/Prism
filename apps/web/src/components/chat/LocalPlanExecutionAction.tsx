import { useAtomValue } from "@effect/atom-react";
import {
  AuthAccessReadScope,
  resolveProjectProviderInstanceEnabled,
  type EnvironmentId,
  type OrchestrationProjectShell,
  type PeerLinkSummary,
  type ProjectId,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useRef, useState } from "react";

import { useEnvironmentIdentities } from "../../state/environments";
import { useProjects, useServerConfigs } from "../../state/entities";
import { offersLinkedEnvironmentsAtom, peerLinkEnvironment } from "../../state/peerLinks";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import {
  localPlanModels,
  localPlanRemoteProjects,
  type LocalPlanTarget,
} from "./localPlanExecution";

interface LocalPlanExecutionProps {
  readonly environmentId: EnvironmentId;
  readonly providersByEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<ServerProvider>>;
  readonly projectProviderEnabled: (instanceId: ProviderInstanceId) => boolean;
  readonly onExecute: (target: LocalPlanTarget) => Promise<void>;
}

type LocalPlanLink = Pick<PeerLinkSummary, "environmentId" | "label" | "access" | "status">;

type LocalPlanExecutionActionProps = LocalPlanExecutionProps & {
  readonly project:
    | (Pick<OrchestrationProjectShell, "id" | "repositoryIdentity"> & {
        readonly environmentId: EnvironmentId;
      })
    | null;
};

export function LocalPlanExecutionAction(props: LocalPlanExecutionActionProps) {
  const [open, setOpen] = useState(false);
  const inFlight = useRef(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!inFlight.current) setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="xs" />}>
        <T>Run plan with a local model</T>
      </DialogTrigger>
      <DialogPopup>
        {open ? (
          <LinkedPlanExecutionForm
            {...props}
            onCancel={() => setOpen(false)}
            onExecute={async (target) => {
              if (inFlight.current) return;
              inFlight.current = true;
              try {
                await props.onExecute(target);
              } catch (cause) {
                inFlight.current = false;
                throw cause;
              }
              inFlight.current = false;
              setOpen(false);
            }}
          />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

function LinkedPlanExecutionForm(
  props: LocalPlanExecutionActionProps & { readonly onCancel: () => void },
) {
  const environmentId = props.environmentId;
  const offered = useAtomValue(offersLinkedEnvironmentsAtom(environmentId));
  const canReadAccess = useEnvironmentScope(environmentId, AuthAccessReadScope);
  const identities = useEnvironmentIdentities();
  const projects = useProjects();
  const configs = useServerConfigs();
  const links = useEnvironmentQuery(
    offered && canReadAccess ? peerLinkEnvironment.list({ environmentId, input: {} }) : null,
  );
  const names = new Map(identities.map(({ environmentId, label }) => [environmentId, label]));
  return (
    <LocalPlanExecutionForm
      {...props}
      remoteProjects={localPlanRemoteProjects(props.project, projects)}
      remoteProviderEnabled={(environmentId, projectId, instanceId) => {
        const settings = configs.get(environmentId)?.settings;
        return (
          settings !== undefined &&
          resolveProjectProviderInstanceEnabled(settings, projectId, instanceId)
        );
      }}
      links={(links.data?.links ?? []).map((link) => ({
        ...link,
        label: names.get(link.environmentId) ?? link.label,
      }))}
    />
  );
}

export function LocalPlanExecutionForm({
  environmentId,
  links,
  providersByEnvironment,
  projectProviderEnabled,
  remoteProjects,
  remoteProviderEnabled,
  onExecute,
  onCancel,
}: LocalPlanExecutionProps & {
  readonly links: ReadonlyArray<LocalPlanLink>;
  readonly remoteProjects: ReadonlyMap<EnvironmentId, ProjectId>;
  readonly remoteProviderEnabled: (
    environmentId: EnvironmentId,
    projectId: ProjectId,
    instanceId: ProviderInstanceId,
  ) => boolean;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const [selectedEnvironment, setSelectedEnvironment] = useState(environmentId);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const environments = [
    { value: environmentId, label: gt("This chat's machine") },
    ...links
      .filter(
        (link) =>
          link.environmentId !== environmentId &&
          link.access !== "read-only" &&
          link.status !== "expired" &&
          remoteProjects.has(link.environmentId),
      )
      .map(({ environmentId: value, label }) => ({ value, label })),
  ];
  const remoteProjectId = remoteProjects.get(selectedEnvironment);
  const models = (
    environments.some(({ value }) => value === selectedEnvironment)
      ? localPlanModels(providersByEnvironment.get(selectedEnvironment) ?? [])
      : []
  )
    .filter(({ providerInstanceId }) =>
      selectedEnvironment === environmentId
        ? projectProviderEnabled(providerInstanceId)
        : remoteProjectId !== undefined &&
          remoteProviderEnabled(selectedEnvironment, remoteProjectId, providerInstanceId),
    )
    .map((model) => ({ ...model, value: JSON.stringify([model.providerInstanceId, model.model]) }));
  const selected = models.find(({ value }) => value === selectedModel);

  async function execute() {
    if (!selected || sending) return;
    setSending(true);
    setError(null);
    try {
      await onExecute({
        environmentId: selectedEnvironment,
        ...(remoteProjectId === undefined ? {} : { projectId: remoteProjectId }),
        providerInstanceId: selected.providerInstanceId,
        model: selected.model,
      });
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : gt("Could not start local execution."),
      );
    }
    setSending(false);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Run plan with a local model</T>
        </DialogTitle>
        <DialogDescription>
          <T>
            The online model will hand off the agreed plan, then review the local model's result in
            this chat.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="grid gap-1">
          <span className="text-sm font-medium">
            <T>Execution machine</T>
          </span>
          <Select
            items={environments}
            value={selectedEnvironment}
            disabled={sending}
            onValueChange={(value) => {
              if (value === null || value === selectedEnvironment) return;
              setSelectedEnvironment(value);
              setSelectedModel(null);
            }}
          >
            <SelectTrigger aria-label={gt("Execution machine")}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {environments.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="grid gap-1">
          <span className="text-sm font-medium">
            <T>Local model</T>
          </span>
          <Select
            items={models}
            value={selected?.value ?? null}
            disabled={sending || models.length === 0}
            onValueChange={setSelectedModel}
          >
            <SelectTrigger aria-label={gt("Local model")}>
              <SelectValue placeholder={gt("Select a local model")} />
            </SelectTrigger>
            <SelectPopup>
              {models.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {models.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <T>
                Connect to this machine in Relay and configure Ollama, LM Studio, or MLX-LM in its
                provider settings.
              </T>
            </p>
          ) : null}
        </div>
        {error === null ? null : (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={sending}>
          <T>Cancel</T>
        </Button>
        <Button onClick={execute} disabled={!selected || sending}>
          <T>Approve and run</T>
        </Button>
      </DialogFooter>
    </>
  );
}
