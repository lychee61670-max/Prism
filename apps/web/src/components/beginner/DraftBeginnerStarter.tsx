import {
  ArrowUpRightIcon,
  BookOpenIcon,
  FolderSearchIcon,
  GlobeIcon,
  PaletteIcon,
  XIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";

import { Button, InlineButton } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { openBeginnerGuide } from "./beginnerGuideBus";

interface StarterTemplate {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly subtitle: string;
  readonly prompt: string;
}

const BEGINNER_STARTER_TEMPLATES: ReadonlyArray<StarterTemplate> = [
  {
    id: "webpage",
    icon: GlobeIcon,
    title: msg("Create a webpage or mini tool"),
    subtitle: msg("Describe your idea and let AI build a live preview step by step"),
    prompt: msg(
      "I have almost no programming background. Please help me build a clean, modern webpage or small tool. First ask me 2-3 simple questions to confirm what I want, then explain every step in plain language.",
    ),
  },
  {
    id: "explain-folder",
    icon: FolderSearchIcon,
    title: msg("Explain & organize this folder"),
    subtitle: msg("Understand what files are here without reading raw code"),
    prompt: msg(
      "I am new to programming. Please look at the files in this folder, explain in plain language what this project does and how it is structured, and tell me before making any edits.",
    ),
  },
  {
    id: "edit-safely",
    icon: PaletteIcon,
    title: msg("Safely edit text, colors, or layout"),
    subtitle: msg("Describe the change and ask AI to explain it first"),
    prompt: msg(
      "I want to update the text, colors, or layout in this project without breaking anything. Please ask what I want to change, explain what will happen before editing, and keep changes small and reversible.",
    ),
  },
  {
    id: "automate",
    icon: ZapIcon,
    title: msg("Automate a repetitive task"),
    subtitle: msg("Batch rename files, tidy spreadsheets, or write a one-click helper"),
    prompt: msg(
      "Help me create a simple automation helper for a repetitive task (such as renaming files, organizing tables, or summarizing documents). Ask me about my task first and explain how to run it safely.",
    ),
  },
];

export function DraftBeginnerStarter({
  onPickPrompt,
  onHide,
}: {
  readonly onPickPrompt: (prompt: string) => void;
  readonly onHide: () => void;
}) {
  const gt = useGT();
  const m = useMessages();

  return (
    <section
      aria-label={gt("Beginner starter templates and guide")}
      className="mx-auto w-full space-y-3 pt-1"
      data-beginner-starter="true"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <T>A little inspiration</T>
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={() => openBeginnerGuide("start")}
          >
            <BookOpenIcon className="size-3" aria-hidden />
            <T>Feature guide (Git, Branches, PR)</T>
          </Button>
          <Tooltip>
            <TooltipTrigger
              render={
                <InlineButton tone="muted" aria-label={gt("Hide beginner tips")} onClick={onHide} />
              }
            >
              <XIcon className="size-3.5" aria-hidden />
            </TooltipTrigger>
            <TooltipPopup side="top">
              <T>Hide beginner tips (you can re-enable them in Settings)</T>
            </TooltipPopup>
          </Tooltip>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {BEGINNER_STARTER_TEMPLATES.map((template) => {
          const Icon = template.icon;
          return (
            <button
              key={template.id}
              type="button"
              onClick={() => onPickPrompt(m(template.prompt))}
              className="group relative flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 bg-card/70 p-4 text-left transition-[background-color,border-color,box-shadow] hover:border-primary/35 hover:bg-card hover:shadow-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-primary">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block pr-3 text-xs font-medium leading-relaxed text-foreground">
                  {m(template.title)}
                </span>
                <span className="mt-1 block text-2xs leading-relaxed text-muted-foreground">
                  {m(template.subtitle)}
                </span>
              </span>
              <ArrowUpRightIcon
                className="absolute right-3 top-3 size-3.5 text-muted-foreground/50 group-hover:text-primary"
                aria-hidden
              />
            </button>
          );
        })}
      </div>
      <p className="px-0.5 text-2xs leading-relaxed text-muted-foreground">
        <T>
          Before sending, review the permissions menu. Supervised mode is a good starting point.
          Templates fill in a draft; you can edit it before sending.
        </T>
      </p>
    </section>
  );
}
