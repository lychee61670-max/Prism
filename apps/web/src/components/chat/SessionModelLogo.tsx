import { ProviderDriverKind } from "@t3tools/contracts";
import { ClaudeAI, OpenAI, QwenIcon } from "../Icons";
import geminiLogo from "../mcp/logos/gemini.png";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { cn } from "../../lib/utils";

export function sessionModelBrand(id: string) {
  const model = id.toLowerCase().split("/").at(-1) ?? "";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- Model-family trademark, unchanged across locales.
  if (/^qwen(?:\d|[._:-]|$)/.test(model)) return "Qwen";
  if (/^(?:gpt-|chatgpt|o[134](?:[-.]|$))/.test(model)) return "OpenAI";
  if (/^claude(?:[-.]|$)/.test(model)) return "Claude";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- Model-family trademark, unchanged across locales.
  if (/^gemini(?:[-.]|$)/.test(model)) return "Gemini";
  if (/^deepseek(?:[-.:]|$)/.test(model)) return "DeepSeek";
  if (/^minimax(?:[-.:]|$)/.test(model)) return "MiniMax";
  if (/^(?:chat)?glm(?:[-.\d]|$)/.test(model)) return "GLM";
  return null;
}

export function SessionModelLogo(props: { model: string; className?: string }) {
  const label = sessionModelBrand(props.model);
  const Icon =
    label === "Qwen"
      ? QwenIcon
      : label === "OpenAI"
        ? OpenAI
        : label === "Claude"
          ? ClaudeAI
          : null;
  const className = cn("inline-flex shrink-0 items-center justify-center", props.className);
  if (Icon && label)
    return (
      <span role="img" aria-label={label} className={className}>
        <Icon aria-hidden className="size-full" />
      </span>
    );
  if (label === "Gemini")
    return <img src={geminiLogo} alt={label} className={cn(className, "object-contain")} />;
  const brand =
    label === "DeepSeek"
      ? { driver: "deepseek", label: "DeepSeek" }
      : label === "MiniMax"
        ? { driver: "minimax", label: "MiniMax" }
        : label === "GLM"
          ? { driver: "zai", label: "GLM" }
          : null;
  if (!brand) return null;
  return (
    <span role="img" aria-label={brand.label} className={className}>
      <ProviderInstanceIcon
        driverKind={ProviderDriverKind.make(brand.driver)}
        displayName={brand.label}
        className="size-full"
        iconClassName="size-full"
      />
    </span>
  );
}
