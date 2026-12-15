import { environmentMcpUrl } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import { CheckIcon, CopyIcon } from "lucide-react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { usePreparedConnection } from "~/state/session";
import { useAccessEnvironment } from "../settings/useAccessEnvironment";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { WizardHeader, WizardPanel, WizardPopup } from "../ui/wizard";

const requestAtom = Atom.make<{ readonly environmentId: EnvironmentId | null } | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mcp:use-in-another-app"),
);

/** Opens the wizard for `environmentId`, or for the one Sharing & access picks when null. */
export function openUseInAnotherApp(environmentId: EnvironmentId | null): void {
  appAtomRegistry.set(requestAtom, { environmentId });
}

const close = () => appAtomRegistry.set(requestAtom, null);

/** Hosted once at the root, so Cmd-K and Settings can open it from anywhere. */
export function UseInAnotherAppDialogHost() {
  const request = useAtomValue(requestAtom);
  return request === null ? null : <UseInAnotherAppDialog requested={request.environmentId} />;
}

function UseInAnotherAppDialog({ requested }: { readonly requested: EnvironmentId | null }) {
  const { environment, label } = useAccessEnvironment(requested);
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const prepared = usePreparedConnection(environment?.environmentId ?? null);
  const connectedTarget = prepared._tag === "Some" ? prepared.value.target : null;
  const mcpUrl =
    environment === null
      ? null
      : environmentMcpUrl({
          entry: environment.entry,
          relayHttpBaseUrl: undefined,
          connectedTarget,
        });
  const title = `${gt("Use Prism in another app (MCP)")} · ${label ?? "Prism"}`;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <WizardPopup>
        <WizardHeader title={title} />
        <WizardPanel>
          <div className="space-y-3 py-2">
            {environment === null ? (
              <p className="text-sm font-medium text-foreground">
                {gt("Connect to an environment first.")}
              </p>
            ) : mcpUrl ? (
              <>
                <p className="text-sm text-muted-foreground">
                  {gt("Add this direct MCP server URL in your external MCP client:")}
                </p>
                <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                    {mcpUrl}
                  </code>
                  <Button size="xs" variant="outline" onClick={() => copyToClipboard(mcpUrl)}>
                    {isCopied ? (
                      <CheckIcon className="size-3.5" />
                    ) : (
                      <CopyIcon className="size-3.5" />
                    )}
                    {isCopied ? gt("Copied") : gt("Copy")}
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {gt("No direct MCP URL is available for this environment yet.")}
              </p>
            )}
          </div>
        </WizardPanel>
      </WizardPopup>
    </Dialog>
  );
}
