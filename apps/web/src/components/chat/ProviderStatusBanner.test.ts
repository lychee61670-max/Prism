import { describe, expect, it, vi } from "vite-plus/test";
import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import { mFallback } from "gt-react";
import type { MessageResolver } from "../../i18n/messages";
import {
  dismissProviderStatusBannerForSession,
  getProviderStatusBannerKey,
  getProviderStatusDismissalKey,
  getProviderStatusDisplayName,
  getProviderStatusMessage,
  isProviderStatusBannerDismissedForSession,
  shouldShowProviderStatusBanner,
} from "./ProviderStatusBanner";

const provider: ServerProvider = {
  instanceId: ProviderInstanceId.make("codex-work"),
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-09-22T00:00:00Z",
  models: [],
  skills: [],
  slashCommands: [],
  compatibilityAdvisory: {
    status: "unsupported",
    message: "Unsupported version. Use 2.0.0.",
    recommendedVersion: "2.0.0",
    recommendedRange: null,
  },
};

function shownAfterDismissing(dismissed: ServerProvider, shown: ServerProvider): boolean {
  return shouldShowProviderStatusBanner(
    shown,
    getProviderStatusBannerKey(shown) === getProviderStatusBannerKey(dismissed),
  );
}

it("localizes default local-provider names and setup guidance, not custom names or diagnostics", () => {
  const local = { ...provider, driver: ProviderDriverKind.make("local") };
  const guidance =
    "Choose a preset (Ollama, LM Studio, MLX-LM) or enter an OpenAI-compatible local endpoint to discover models.";
  const resolve = ((message: string | null | undefined) => {
    if (message == null) return message;
    const text = mFallback(message);
    return text === "Local models"
      ? "本地模型"
      : text === guidance
        ? "选择预设以发现本地模型。"
        : text;
  }) as MessageResolver;
  expect(getProviderStatusDisplayName(local, resolve)).toBe("本地模型");
  expect(getProviderStatusDisplayName({ ...local, displayName: "Local Models" }, resolve)).toBe(
    "本地模型",
  );
  expect(getProviderStatusDisplayName({ ...local, displayName: "Local" }, resolve)).toBe(
    "本地模型",
  );
  expect(getProviderStatusDisplayName({ ...local, displayName: "My Ollama" }, resolve)).toBe(
    "My Ollama",
  );
  expect(getProviderStatusMessage({ ...local, message: guidance }, resolve)).toBe(
    "选择预设以发现本地模型。",
  );
  expect(getProviderStatusMessage({ ...local, message: "Custom endpoint error" }, resolve)).toBe(
    "Custom endpoint error",
  );
  expect(getProviderStatusMessage({ ...provider, message: guidance }, resolve)).toBe(guidance);
});

describe("compatibility banners", () => {
  it("shows and dismisses a warning on a healthy provider, then clears it after policy relaxation", () => {
    expect(shouldShowProviderStatusBanner(provider, false)).toBe(true);
    expect(shownAfterDismissing(provider, provider)).toBe(false);
    expect(shownAfterDismissing(provider, { ...provider, version: "1.0.1" })).toBe(true);
    const relaxed: ServerProvider = {
      ...provider,
      compatibilityAdvisory: {
        ...provider.compatibilityAdvisory!,
        status: "supported",
        message: null,
      },
    };
    expect(getProviderStatusBannerKey(relaxed)).toBeNull();
    expect(getProviderStatusBannerKey({ ...provider, status: "disabled" })).toBeNull();
    expect(
      getProviderStatusBannerKey({
        ...provider,
        compatibilityAdvisory: { ...provider.compatibilityAdvisory!, status: "graceful" },
      }),
    ).toBeNull();
  });

  it("shows downgrade guidance instead of a broken OpenCode inventory timeout", () => {
    const message = "This provider version is known to be incompatible. Use 1.14.19.";
    const broken: ServerProvider = {
      ...provider,
      driver: ProviderDriverKind.make("opencode"),
      version: "2.0.3",
      status: "error",
      auth: { status: "unknown" },
      message: "Failed to load OpenCode provider inventory: Timed out waiting for server start.",
      compatibilityAdvisory: {
        status: "broken",
        message,
        recommendedVersion: "1.14.19",
        recommendedRange: ">=1.14.19 <2.0.0",
      },
    };
    expect(shouldShowProviderStatusBanner(broken, false)).toBe(true);
    const timeoutOnly: ServerProvider = {
      ...broken,
      compatibilityAdvisory: {
        ...broken.compatibilityAdvisory!,
        status: "supported",
        message: null,
      },
    };
    expect(shownAfterDismissing(timeoutOnly, broken)).toBe(true);
    expect(shownAfterDismissing(broken, broken)).toBe(false);
    expect(
      shownAfterDismissing(broken, {
        ...broken,
        compatibilityAdvisory: { ...broken.compatibilityAdvisory!, message: "Use 1.14.20." },
      }),
    ).toBe(true);
    expect(getProviderStatusMessage(broken)).toBe(message);
    expect(
      getProviderStatusMessage({
        ...broken,
        compatibilityAdvisory: {
          ...broken.compatibilityAdvisory!,
          status: "supported",
          message: null,
        },
      }),
    ).toBe(broken.message);
    expect(getProviderStatusMessage({ ...broken, auth: { status: "unauthenticated" } })).toBe(
      broken.message,
    );
  });
});

describe("Codex startup diagnostics", () => {
  it("preserves the binary path and routes known startup messages through the resolver", () => {
    const failing: ServerProvider = {
      ...provider,
      installed: false,
      status: "error",
      message:
        "Could not start Codex CLI (`/opt/codex cli`). Check Settings → Providers → Codex → Binary path on the server. Make sure the configured executable exists and can be run.",
    };
    const resolve = vi.fn(() => "localized startup error") as unknown as MessageResolver;
    expect(getProviderStatusMessage(failing, resolve)).toBe("localized startup error");
    expect(getProviderStatusMessage(failing)).toContain("/opt/codex cli");
    expect(getProviderStatusMessage({ ...failing, message: "Other probe error." }, resolve)).toBe(
      "Other probe error.",
    );
  });
});

describe("banner dismissal", () => {
  const { compatibilityAdvisory: _advisory, ...healthy } = provider;
  const failing: ServerProvider = {
    ...healthy,
    instanceId: ProviderInstanceId.make("codex-dismissal"),
    status: "error",
    message: "Could not start Codex CLI.",
  };

  it("keeps a dismissed status hidden in other views until the status changes", () => {
    const key = getProviderStatusDismissalKey("environment-a", failing);
    expect(isProviderStatusBannerDismissedForSession(key)).toBe(false);

    dismissProviderStatusBannerForSession(key);

    expect(
      isProviderStatusBannerDismissedForSession(
        getProviderStatusDismissalKey("environment-a", failing),
      ),
    ).toBe(true);
    expect(
      isProviderStatusBannerDismissedForSession(
        getProviderStatusDismissalKey("environment-a", { ...failing, message: "Codex exited." }),
      ),
    ).toBe(false);
  });

  it("keeps a dismissal to the environment it was taken in", () => {
    dismissProviderStatusBannerForSession(getProviderStatusDismissalKey("environment-c", failing));

    expect(
      isProviderStatusBannerDismissedForSession(
        getProviderStatusDismissalKey("environment-d", failing),
      ),
    ).toBe(false);
  });
});
