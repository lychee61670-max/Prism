import type { EnvironmentId, McpServerConfig } from "@t3tools/contracts";
import * as Result from "effect/Result";
import { useState } from "react";
import { T, useGT, useMessages, Var } from "gt-react";

import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  draftFromMcpServer,
  EMPTY_MCP_SERVER_DRAFT,
  mcpServerFromDraft,
  type McpServerDraft,
  type McpServerTransport,
} from "./McpServerDialog.logic";

/** Mounted per open, so each open starts from a fresh draft. */
export function McpServerDialog({
  onClose,
  environmentId,
  environmentLabel,
  existingNames,
  existing,
}: {
  readonly onClose: () => void;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly existingNames: ReadonlySet<string>;
  readonly existing?: { readonly name: string; readonly config: McpServerConfig };
}) {
  const messages = useMessages();
  const gt = useGT();
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const [draft, setDraft] = useState<McpServerDraft>(
    existing ? draftFromMcpServer(existing.name, existing.config) : EMPTY_MCP_SERVER_DRAFT,
  );
  const [submitted, setSubmitted] = useState(false);

  const result = mcpServerFromDraft(
    draft,
    existingNames,
    existing
      ? { mode: "edit", originalName: existing.name, originalConfig: existing.config }
      : { mode: "add" },
    messages,
  );
  const issues = Result.isFailure(result) ? result.failure : {};
  const nameError = submitted ? issues.name : undefined;
  const commandError = submitted ? issues.command : undefined;
  const envError = submitted ? issues.envText : undefined;
  const urlError = submitted ? issues.url : undefined;
  const headersError = submitted ? issues.headersText : undefined;

  const update = (patch: Partial<McpServerDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));

  const save = () => {
    setSubmitted(true);
    if (Result.isFailure(result)) return;
    const patch: Record<string, McpServerConfig | null> = {
      [result.success.name]: result.success.config,
    };
    if (existing && existing.name !== result.success.name) {
      patch[existing.name] = null;
    }
    updateSettings({ mcpServers: patch });
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {existing ? gt("Edit {name}", { name: existing.name }) : gt("Add MCP server")}
          </DialogTitle>
          <DialogDescription>
            <T>
              Enabled MCP servers are passed to new agent sessions on <Var>{environmentLabel}</Var>.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id="mcp-server-form"
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="mcp-server-name">
                <T>Name</T>
              </Label>
              <Input
                id="mcp-server-name"
                placeholder={gt("filesystem")}
                value={draft.name}
                onChange={(event) => update({ name: event.target.value })}
                maxLength={64}
                aria-invalid={nameError !== undefined}
                aria-describedby={nameError !== undefined ? "mcp-server-name-error" : undefined}
                autoFocus
              />
              {nameError !== undefined ? (
                <p id="mcp-server-name-error" role="alert" className="text-xs text-destructive">
                  {nameError}
                </p>
              ) : null}
            </div>

            <div className="grid gap-1.5">
              <Label>
                <T>Transport</T>
              </Label>
              <ToggleGroup
                value={[draft.transport]}
                onValueChange={(values) => {
                  const next = values[0] as McpServerTransport | undefined;
                  if (next === "stdio" || next === "http") {
                    update({ transport: next });
                  }
                }}
              >
                <Toggle value="stdio" size="sm">
                  <T>Command (stdio)</T>
                </Toggle>
                <Toggle value="http" size="sm">
                  <T>HTTP</T>
                </Toggle>
              </ToggleGroup>
            </div>

            {draft.transport === "stdio" ? (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="mcp-server-command">
                    <T>Command</T>
                  </Label>
                  <Input
                    id="mcp-server-command"
                    placeholder="npx"
                    value={draft.command}
                    onChange={(event) => update({ command: event.target.value })}
                    aria-invalid={commandError !== undefined}
                    aria-describedby={
                      commandError !== undefined ? "mcp-server-command-error" : undefined
                    }
                  />
                  {commandError !== undefined ? (
                    <p
                      id="mcp-server-command-error"
                      role="alert"
                      className="text-xs text-destructive"
                    >
                      {commandError}
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-1.5">
                  <Label htmlFor="mcp-server-args">
                    <T>Arguments</T>
                  </Label>
                  <Textarea
                    id="mcp-server-args"
                    rows={3}
                    placeholder={"-y\n@modelcontextprotocol/server-filesystem\n/path/to/dir"}
                    value={draft.argsText}
                    onChange={(event) => update({ argsText: event.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">
                    <T>One argument per line.</T>
                  </p>
                </div>

                <div className="grid gap-1.5">
                  <Label htmlFor="mcp-server-env">
                    <T>Environment variables</T>
                  </Label>
                  <Textarea
                    id="mcp-server-env"
                    rows={3}
                    placeholder={gt("API_KEY=your-token")}
                    value={draft.envText}
                    onChange={(event) => update({ envText: event.target.value })}
                    aria-invalid={envError !== undefined}
                    aria-describedby={envError !== undefined ? "mcp-server-env-error" : undefined}
                  />
                  {envError !== undefined ? (
                    <p id="mcp-server-env-error" role="alert" className="text-xs text-destructive">
                      {envError}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      <T>Optional KEY=VALUE pairs, one per line.</T>
                    </p>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="mcp-server-url">
                    <T>URL</T>
                  </Label>
                  <Input
                    id="mcp-server-url"
                    type="url"
                    placeholder="https://mcp.example.com/mcp"
                    value={draft.url}
                    onChange={(event) => update({ url: event.target.value })}
                    aria-invalid={urlError !== undefined}
                    aria-describedby={urlError !== undefined ? "mcp-server-url-error" : undefined}
                  />
                  {urlError !== undefined ? (
                    <p id="mcp-server-url-error" role="alert" className="text-xs text-destructive">
                      {urlError}
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-1.5">
                  <Label htmlFor="mcp-server-headers">
                    <T>Headers</T>
                  </Label>
                  <Textarea
                    id="mcp-server-headers"
                    rows={3}
                    placeholder={gt("Authorization: Bearer your-token")}
                    value={draft.headersText}
                    onChange={(event) => update({ headersText: event.target.value })}
                    aria-invalid={headersError !== undefined}
                    aria-describedby={
                      headersError !== undefined ? "mcp-server-headers-error" : undefined
                    }
                  />
                  {headersError !== undefined ? (
                    <p
                      id="mcp-server-headers-error"
                      role="alert"
                      className="text-xs text-destructive"
                    >
                      {headersError}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      <T>Optional Header-Name: value pairs, one per line.</T>
                    </p>
                  )}
                </div>
              </>
            )}
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button type="submit" form="mcp-server-form">
            {existing ? <T>Save</T> : <T>Add server</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
