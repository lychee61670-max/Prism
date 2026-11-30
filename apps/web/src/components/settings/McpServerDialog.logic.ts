import type { McpServerConfig } from "@t3tools/contracts";
import * as Result from "effect/Result";
import { msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

export type McpServerTransport = McpServerConfig["transport"];

export interface McpServerDraft {
  readonly name: string;
  readonly transport: McpServerTransport;
  readonly enabled: boolean;
  readonly command: string;
  readonly argsText: string;
  readonly envText: string;
  readonly url: string;
  readonly headersText: string;
}

export interface McpServerDraftIssues {
  readonly name?: string;
  readonly command?: string;
  readonly envText?: string;
  readonly url?: string;
  readonly headersText?: string;
}

const RESERVED_MCP_SERVER_NAMES = new Set(["t3-code", "t3-code-direct"]);
const REDACTED_SECRET_MARKER = "\u2022\u2022\u2022\u2022\u2022\u2022";

export const EMPTY_MCP_SERVER_DRAFT: McpServerDraft = {
  name: "",
  transport: "stdio",
  enabled: true,
  command: "",
  argsText: "",
  envText: "",
  url: "",
  headersText: "",
};

export function draftFromMcpServer(name: string, config: McpServerConfig): McpServerDraft {
  if (config.transport === "stdio") {
    return {
      name,
      transport: "stdio",
      enabled: config.enabled,
      command: config.command,
      argsText: config.args.join("\n"),
      envText: Object.entries(config.env)
        .map(([key, value]) => `${key}=${value}`)
        .join("\n"),
      url: "",
      headersText: "",
    };
  }
  return {
    name,
    transport: "http",
    enabled: config.enabled,
    command: "",
    argsText: "",
    envText: "",
    url: config.url,
    headersText: Object.entries(config.headers)
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n"),
  };
}

function parseKeyValueLines(
  text: string,
  separator: "=" | ":",
): Result.Result<Record<string, string>, string> {
  const entries: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    let index: number;
    if (separator === ":") {
      const colonIndex = line.indexOf(":");
      const equalsIndex = line.indexOf("=");
      if (colonIndex > 0 && equalsIndex > 0) {
        index = Math.min(colonIndex, equalsIndex);
      } else {
        index = colonIndex > 0 ? colonIndex : equalsIndex;
      }
    } else {
      index = line.indexOf("=");
    }
    if (index <= 0) {
      return Result.fail(line);
    }
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim();
    if (key.length === 0) {
      return Result.fail(line);
    }
    entries[key] = value;
  }
  return Result.succeed(entries);
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function mcpServerFromDraft(
  draft: McpServerDraft,
  existingNames: ReadonlySet<string>,
  mode:
    | { readonly mode: "add" }
    | {
        readonly mode: "edit";
        readonly originalName: string;
        readonly originalConfig?: McpServerConfig;
      },
  m: MessageResolver,
): Result.Result<
  { readonly name: string; readonly config: McpServerConfig },
  McpServerDraftIssues
> {
  const issues: {
    name?: string;
    command?: string;
    envText?: string;
    url?: string;
    headersText?: string;
  } = {};

  const name = draft.name.trim();
  if (name.length === 0) {
    issues.name = m(msg("Enter a server name."));
  } else if (name.includes(".")) {
    issues.name = m(msg("Server names cannot contain periods."));
  } else if (RESERVED_MCP_SERVER_NAMES.has(name)) {
    issues.name = m(msg("That name is reserved by Prism."));
  } else if (existingNames.has(name) && (mode.mode === "add" || name !== mode.originalName)) {
    issues.name = m(msg("An MCP server with this name already exists."));
  }

  const isRenaming = mode.mode === "edit" && name !== mode.originalName;

  if (draft.transport === "stdio") {
    const command = draft.command.trim();
    if (command.length === 0) {
      issues.command = m(msg("Enter a command to run."));
    }
    const envResult = parseKeyValueLines(draft.envText, "=");
    if (Result.isFailure(envResult)) {
      issues.envText = m(msg("Use KEY=VALUE format, one variable per line."));
    } else if (
      isRenaming &&
      Object.values(envResult.success).some((value) => value === REDACTED_SECRET_MARKER)
    ) {
      issues.envText = m(msg("Re-enter redacted values when renaming a server."));
    }
    if (Object.keys(issues).length > 0 || Result.isFailure(envResult)) {
      return Result.fail(issues);
    }
    const preserveOriginalArgs =
      mode.mode === "edit" &&
      mode.originalConfig?.transport === "stdio" &&
      draft.argsText === mode.originalConfig.args.join("\n");
    const args = preserveOriginalArgs
      ? [...mode.originalConfig.args]
      : draft.argsText
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line.length > 0);
    return Result.succeed({
      name,
      config: {
        transport: "stdio",
        enabled: draft.enabled,
        command,
        args,
        env: envResult.success,
      },
    });
  }

  const url = draft.url.trim();
  if (url.length === 0) {
    issues.url = m(msg("Enter an HTTP or HTTPS URL."));
  } else if (!isValidHttpUrl(url)) {
    issues.url = m(msg("Enter a valid http:// or https:// URL."));
  }
  const headersResult = parseKeyValueLines(draft.headersText, ":");
  if (Result.isFailure(headersResult)) {
    issues.headersText = m(msg("Use Header-Name: value format, one header per line."));
  } else if (
    isRenaming &&
    Object.values(headersResult.success).some((value) => value === REDACTED_SECRET_MARKER)
  ) {
    issues.headersText = m(msg("Re-enter redacted values when renaming a server."));
  }
  if (Object.keys(issues).length > 0 || Result.isFailure(headersResult)) {
    return Result.fail(issues);
  }
  return Result.succeed({
    name,
    config: {
      transport: "http",
      enabled: draft.enabled,
      url,
      headers: headersResult.success,
    },
  });
}

export function formatMcpServerSummary(config: McpServerConfig): string {
  if (config.transport === "stdio") {
    return [config.command, ...config.args].join(" ");
  }
  return config.url;
}
