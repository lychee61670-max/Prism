import type { ServerProvider } from "@t3tools/contracts";
import { msg } from "gt-react";

import { type MessageResolver } from "./messages";

const STATUS_MESSAGES = new Map<string, string>([
  [
    "local:Choose a preset (Ollama, LM Studio, MLX-LM) or enter an OpenAI-compatible local endpoint to discover models.",
    msg(
      "Choose a preset (Ollama, LM Studio, MLX-LM) or enter an OpenAI-compatible local endpoint to discover models.",
    ),
  ],
  ["local:Checking local model endpoint...", msg("Checking local model endpoint...")],
  [
    "local:Local Models is disabled in Relay settings.",
    msg("Local Models is disabled in Relay settings."),
  ],
  [
    "local:Local Models runs through the Codex CLI so files and MCP work. Install `codex` or set Codex binary path.",
    msg(
      "Local Models runs through the Codex CLI so files and MCP work. Install `codex` or set Codex binary path.",
    ),
  ],
  [
    "deepseek:Add a DeepSeek API key in provider settings or set DEEPSEEK_API_KEY.",
    msg("Add a DeepSeek API key in provider settings or set DEEPSEEK_API_KEY."),
  ],
  ["deepseek:DeepSeek is disabled in settings.", msg("DeepSeek is disabled in settings.")],
  [
    "deepseek:Timed out while checking the DeepSeek API.",
    msg("Timed out while checking the DeepSeek API."),
  ],
  ["codex:Codex is disabled in T3 Code settings.", msg("Codex is disabled in T3 Code settings.")],
  [
    "codex:Codex provider status has not been checked in this session yet.",
    msg("Codex provider status has not been checked in this session yet."),
  ],
  [
    "codex:Timed out while checking Codex app-server provider status.",
    msg("Timed out while checking Codex app-server provider status."),
  ],
  [
    "codex:Codex did not return its model catalog in time.",
    msg("Codex did not return its model catalog in time."),
  ],
  ["antigravity:Checking Antigravity availability.", msg("Checking Antigravity availability.")],
  [
    "antigravity:Antigravity is installed. Google account access is not checked yet.",
    msg("Antigravity is installed. Google account access is not checked yet."),
  ],
  [
    "antigravity:Antigravity is disabled in T3 Code settings.",
    msg("Antigravity is disabled in T3 Code settings."),
  ],
  [
    "antigravity:Sign in with Google to use Antigravity.",
    msg("Sign in with Google to use Antigravity."),
  ],
  [
    "antigravity:Gemini Enterprise needs a GCP project and location in the Antigravity provider settings.",
    msg("Gemini Enterprise needs a GCP project and location in the Antigravity provider settings."),
  ],
  [
    "antigravity:Enter a Gemini API key in the Antigravity provider settings.",
    msg("Enter a Gemini API key in the Antigravity provider settings."),
  ],
  [
    "antigravity:Agent Platform needs an API key, or a GCP project and location, in the Antigravity provider settings.",
    msg(
      "Agent Platform needs an API key, or a GCP project and location, in the Antigravity provider settings.",
    ),
  ],
]);

export function localizeProviderStatusMessage(
  status: ServerProvider,
  resolve: MessageResolver,
): string | undefined {
  const message = status.message;
  if (!message) return message;
  if (status.driver === "codex" && !status.installed && status.status === "error") {
    const startupFailure =
      /^Could not start Codex CLI \(`(.+?)`\)\. Check Settings → Providers → Codex → Binary path on the server\. (Installing ChatGPT or Codex desktop may not add codex to PATH\.|Make sure the configured executable exists and can be run\.)$/.exec(
        message,
      );
    if (startupFailure?.[1]) {
      const binary = startupFailure[1];
      return binary === "codex"
        ? resolve(
            msg(
              "Could not start Codex CLI ({binary}). Check the server's Codex binary path in Settings → Agent Providers. Installing ChatGPT or Codex desktop may not add codex to PATH.",
              { binary },
            ),
          )
        : resolve(
            msg(
              "Could not start Codex CLI ({binary}). Check the server's Codex binary path in Settings → Agent Providers and make sure the configured executable can be run.",
              { binary },
            ),
          );
    }
  }
  const knownMessage = STATUS_MESSAGES.get(`${status.driver}:${message}`);
  return knownMessage === undefined ? message : resolve(knownMessage);
}
