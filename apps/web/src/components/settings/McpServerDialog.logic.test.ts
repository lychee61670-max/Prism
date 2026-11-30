import * as Result from "effect/Result";
import { describe, expect, it } from "vite-plus/test";

import type { MessageResolver } from "../../i18n/messages";
import {
  draftFromMcpServer,
  EMPTY_MCP_SERVER_DRAFT,
  formatMcpServerSummary,
  mcpServerFromDraft,
} from "./McpServerDialog.logic";

const identityMessages = ((message: string) => message) as MessageResolver;

describe("McpServerDialog.logic", () => {
  it("parses and round-trips a stdio MCP server draft", () => {
    const result = mcpServerFromDraft(
      {
        ...EMPTY_MCP_SERVER_DRAFT,
        name: " filesystem ",
        transport: "stdio",
        command: "npx",
        argsText: "-y\n@modelcontextprotocol/server-filesystem\n/tmp\n",
        envText: "NODE_ENV=production\nAPI_KEY=secret=value",
      },
      new Set(),
      { mode: "add" },
      identityMessages,
    );
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    expect(result.success).toEqual({
      name: "filesystem",
      config: {
        transport: "stdio",
        enabled: true,
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
        env: { NODE_ENV: "production", API_KEY: "secret=value" },
      },
    });
    expect(formatMcpServerSummary(result.success.config)).toBe(
      "npx -y @modelcontextprotocol/server-filesystem /tmp",
    );
    expect(draftFromMcpServer(result.success.name, result.success.config)).toEqual({
      name: "filesystem",
      transport: "stdio",
      enabled: true,
      command: "npx",
      argsText: "-y\n@modelcontextprotocol/server-filesystem\n/tmp",
      envText: "NODE_ENV=production\nAPI_KEY=secret=value",
      url: "",
      headersText: "",
    });
  });

  it("parses and round-trips an HTTP MCP server draft", () => {
    const result = mcpServerFromDraft(
      {
        ...EMPTY_MCP_SERVER_DRAFT,
        name: "docs",
        transport: "http",
        enabled: false,
        url: "https://mcp.example.com/v1",
        headersText:
          "Authorization: Bearer abc=def\nX-Custom=123\nX-Endpoint=https://example.com/mcp",
      },
      new Set(),
      { mode: "add" },
      identityMessages,
    );
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    expect(result.success).toEqual({
      name: "docs",
      config: {
        transport: "http",
        enabled: false,
        url: "https://mcp.example.com/v1",
        headers: {
          Authorization: "Bearer abc=def",
          "X-Custom": "123",
          "X-Endpoint": "https://example.com/mcp",
        },
      },
    });
    expect(formatMcpServerSummary(result.success.config)).toBe("https://mcp.example.com/v1");
  });

  it("rejects reserved, dotted, duplicate, and invalid fields", () => {
    const reserved = mcpServerFromDraft(
      { ...EMPTY_MCP_SERVER_DRAFT, name: "t3-code", command: "npx" },
      new Set(),
      { mode: "add" },
      identityMessages,
    );
    expect(Result.isFailure(reserved)).toBe(true);
    if (Result.isFailure(reserved)) expect(reserved.failure.name).toBeDefined();

    const dotted = mcpServerFromDraft(
      { ...EMPTY_MCP_SERVER_DRAFT, name: "my.server", command: "npx" },
      new Set(),
      { mode: "add" },
      identityMessages,
    );
    expect(Result.isFailure(dotted)).toBe(true);
    if (Result.isFailure(dotted)) expect(dotted.failure.name).toBeDefined();

    const duplicate = mcpServerFromDraft(
      { ...EMPTY_MCP_SERVER_DRAFT, name: "existing", command: "npx" },
      new Set(["existing"]),
      { mode: "add" },
      identityMessages,
    );
    expect(Result.isFailure(duplicate)).toBe(true);
    if (Result.isFailure(duplicate)) expect(duplicate.failure.name).toBeDefined();

    const sameNameEdit = mcpServerFromDraft(
      { ...EMPTY_MCP_SERVER_DRAFT, name: "existing", command: "npx" },
      new Set(["existing"]),
      { mode: "edit", originalName: "existing" },
      identityMessages,
    );
    expect(Result.isSuccess(sameNameEdit)).toBe(true);

    const invalidHttp = mcpServerFromDraft(
      { ...EMPTY_MCP_SERVER_DRAFT, name: "bad", transport: "http", url: "ftp://example.com" },
      new Set(),
      { mode: "add" },
      identityMessages,
    );
    expect(Result.isFailure(invalidHttp)).toBe(true);
    if (Result.isFailure(invalidHttp)) expect(invalidHttp.failure.url).toBeDefined();
  });

  it("preserves exact stdio arguments when renaming without modifying args", () => {
    const originalConfig = {
      transport: "stdio" as const,
      enabled: true,
      command: "my-mcp",
      args: ["--prefix", "", " spaced value "],
      env: {},
    };
    const draft = {
      ...draftFromMcpServer("old-name", originalConfig),
      name: "new-name",
    };
    const result = mcpServerFromDraft(
      draft,
      new Set(["old-name"]),
      { mode: "edit", originalName: "old-name", originalConfig },
      identityMessages,
    );
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    expect(result.success).toEqual({
      name: "new-name",
      config: originalConfig,
    });
  });

  it("blocks renaming when redacted credentials have not been re-entered", () => {
    const stdioRename = mcpServerFromDraft(
      {
        ...EMPTY_MCP_SERVER_DRAFT,
        name: "renamed",
        transport: "stdio",
        command: "npx",
        envText: "API_KEY=••••••",
      },
      new Set(["original"]),
      { mode: "edit", originalName: "original" },
      identityMessages,
    );
    expect(Result.isFailure(stdioRename)).toBe(true);
    if (Result.isFailure(stdioRename)) expect(stdioRename.failure.envText).toBeDefined();

    const httpRename = mcpServerFromDraft(
      {
        ...EMPTY_MCP_SERVER_DRAFT,
        name: "renamed",
        transport: "http",
        url: "https://mcp.example.com",
        headersText: "Authorization: ••••••",
      },
      new Set(["original"]),
      { mode: "edit", originalName: "original" },
      identityMessages,
    );
    expect(Result.isFailure(httpRename)).toBe(true);
    if (Result.isFailure(httpRename)) expect(httpRename.failure.headersText).toBeDefined();

    const sameNameRedacted = mcpServerFromDraft(
      {
        ...EMPTY_MCP_SERVER_DRAFT,
        name: "original",
        transport: "stdio",
        command: "npx",
        envText: "API_KEY=••••••",
      },
      new Set(["original"]),
      { mode: "edit", originalName: "original" },
      identityMessages,
    );
    expect(Result.isSuccess(sameNameRedacted)).toBe(true);
  });
});
