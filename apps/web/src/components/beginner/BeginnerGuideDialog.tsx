import {
  BookOpenIcon,
  BotIcon,
  CloudUploadIcon,
  FileDiffIcon,
  FolderGit2Icon,
  FolderIcon,
  GitBranchIcon,
  GitCommitIcon,
  HistoryIcon,
  LockIcon,
  MessageSquareTextIcon,
  ShieldCheckIcon,
  TerminalIcon,
  type LucideIcon,
} from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { useEffect, useState } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { type BeginnerGuideSection, subscribeBeginnerGuide } from "./beginnerGuideBus";

interface GuideTab {
  readonly id: BeginnerGuideSection;
  readonly label: string;
}

interface GuideCardItem {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly badge?: string;
  readonly whatItIs: string;
  readonly whatHappens: string;
}

const GUIDE_TABS: ReadonlyArray<GuideTab> = [
  { id: "start", label: msg("Getting started") },
  { id: "git", label: msg("Git & branches") },
  { id: "actions", label: msg("Before you click") },
  { id: "safety", label: msg("Safety & permissions") },
];

const GUIDE_SECTIONS: Readonly<Record<BeginnerGuideSection, ReadonlyArray<GuideCardItem>>> = {
  start: [
    {
      id: "chat",
      icon: MessageSquareTextIcon,
      title: msg("Conversation (Thread)"),
      badge: msg("Core"),
      whatItIs: msg(
        "Each thread is an independent chat with your AI assistant. You do not need to write code: just describe your goal in plain language.",
      ),
      whatHappens: msg(
        "When you send a message, the AI reads your instructions, plans the steps, and shows you what it is doing along the way.",
      ),
    },
    {
      id: "project",
      icon: FolderIcon,
      title: msg("Project (Folder)"),
      badge: msg("Core"),
      whatItIs: msg(
        "A project is simply a folder on your computer where your files live (for example, a website, notes, or documents).",
      ),
      whatHappens: msg(
        "Picking a project sets the folder where the AI starts working. Starting without a project uses a scratch folder. Your permission mode and provider determine what else the AI can access.",
      ),
    },
    {
      id: "model",
      icon: BotIcon,
      title: msg("AI Engine & Model"),
      whatItIs: msg(
        "Prism connects to the AI assistants already signed in on your computer (such as Claude Code or Codex).",
      ),
      whatHappens: msg(
        "Switching models changes which AI answers your next message. Your previous conversation stays right here.",
      ),
    },
  ],
  git: [
    {
      id: "git-intro",
      icon: HistoryIcon,
      title: msg("What is Git? (Version Time Machine)"),
      badge: msg("Must know"),
      whatItIs: msg(
        "Git tracks versions of your files. A commit creates a saved checkpoint; saving a file alone does not add it to Git history.",
      ),
      whatHappens: msg(
        "Initializing Git sets up local version tracking. Make a commit to save a checkpoint before changing files. Initialization does not upload your files.",
      ),
    },
    {
      id: "branch-intro",
      icon: GitBranchIcon,
      title: msg("What is a Branch? (Parallel Draft Copy)"),
      badge: msg("Must know"),
      whatItIs: msg(
        "A branch names a line of saved versions. You can try an idea on another branch and merge its commits into the main version later.",
      ),
      whatHappens: msg(
        "Switching branches can change the files in your current folder. Unsaved Git changes may carry over or block the switch. Review and commit your work first.",
      ),
    },
    {
      id: "worktree-intro",
      icon: FolderGit2Icon,
      title: msg("Current Folder vs New Worktree (Isolated Copy)"),
      whatItIs: msg(
        "Current checkout edits the selected folder directly. A new worktree puts a branch in a separate folder for this conversation.",
      ),
      whatHappens: msg(
        "A worktree helps separate file edits when you work on multiple tasks. It shares Git history with the project and is not a security sandbox or a backup of uncommitted files.",
      ),
    },
  ],
  actions: [
    {
      id: "commit",
      icon: GitCommitIcon,
      title: msg("Commit (Save a Local Snapshot)"),
      badge: msg("Local only"),
      whatItIs: msg(
        "Saves the current file changes as a named checkpoint in your folder's Git history.",
      ),
      whatHappens: msg(
        "The committed changes are recorded in local Git history. Untracked or excluded files may not be included. Committing alone does not upload anything.",
      ),
    },
    {
      id: "push-pull",
      icon: CloudUploadIcon,
      title: msg("Push (Upload) & Pull (Download Latest)"),
      badge: msg("Syncs online"),
      whatItIs: msg(
        "Push uploads your saved local commits to an online repository (like GitHub). Pull downloads newer changes from online into your computer.",
      ),
      whatHappens: msg(
        "Clicking Push shares or backs up your saved versions online. Clicking Pull updates your local folder with the latest online edits.",
      ),
    },
    {
      id: "pr",
      icon: PullRequestGlyph.pullRequest,
      title: msg("Pull Request / PR (Merge Review Request)"),
      badge: msg("Team review"),
      whatItIs: msg(
        "PR stands for Pull Request: a formal request asking to review and merge your branch's changes into the main version.",
      ),
      whatHappens: msg(
        "Creating a PR opens an online review page for your branch's commits. The target branch changes when the PR is merged; approval requirements depend on the repository.",
      ),
    },
    {
      id: "diff",
      icon: FileDiffIcon,
      title: msg("Changes / Diff (Before & After Comparison)"),
      badge: msg("Read-only"),
      whatItIs: msg(
        "Shows every line the AI added (green +) or removed (red -) compared to the previous saved version.",
      ),
      whatHappens: msg(
        "Opening Changes / Diff only lets you inspect edits; it never modifies your files.",
      ),
    },
  ],
  safety: [
    {
      id: "supervised",
      icon: LockIcon,
      title: msg("Supervised (Ask Before Acting)"),
      badge: msg("Recommended"),
      whatItIs: msg(
        "A good starting point for beginners: the provider asks you to approve actions that require permission.",
      ),
      whatHappens: msg(
        "Review approval cards before allowing an action. Read-only actions and previously allowed actions may run without a new prompt. Exact behavior varies by provider and its settings.",
      ),
    },
    {
      id: "auto-modes",
      icon: ShieldCheckIcon,
      title: msg("Auto-accept Edits / Auto / Full Access"),
      whatItIs: msg(
        "Higher autonomy modes reduce confirmation popups as you grow more comfortable with the AI.",
      ),
      whatHappens: msg(
        "Auto-accept edits allows file changes with fewer prompts. Auto uses the provider's automatic review. Full access generally allows commands and edits without approval. Availability and remaining restrictions vary by provider.",
      ),
    },
    {
      id: "terminal",
      icon: TerminalIcon,
      title: msg("Terminal (Command Line Window)"),
      whatItIs: msg(
        "A built-in text window where Prism or the AI runs tools, installs packages, or launches live previews.",
      ),
      whatHappens: msg(
        "You do not need to memorize commands: you can ask the AI to run things for you, and open the terminal only if you want to watch live output.",
      ),
    },
  ],
};

export function BeginnerGuideDialogHost() {
  const [open, setOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<BeginnerGuideSection>("start");
  const gt = useGT();
  const m = useMessages();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to module-level beginner guide open bus
  useEffect(() => {
    return subscribeBeginnerGuide((section) => {
      setActiveSection(section);
      setOpen(true);
    });
  }, []);

  const items = GUIDE_SECTIONS[activeSection];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <BookOpenIcon className="size-4 text-primary" aria-hidden />
            <DialogTitle>
              <T>Prism Beginner Feature Guide</T>
            </DialogTitle>
          </div>
          <DialogDescription>
            <T>
              Plain-language explanations of Git, branches, pull requests (PR), and permissions,
              including what happens before you click any action.
            </T>
          </DialogDescription>
        </DialogHeader>

        <div
          className="flex flex-wrap gap-1.5 border-b border-border/70 px-6 pb-3"
          role="group"
          aria-label={gt("Guide topics")}
        >
          {GUIDE_TABS.map((tab) => {
            const selected = tab.id === activeSection;
            return (
              <Button
                key={tab.id}
                type="button"
                size="sm"
                variant={selected ? "secondary" : "ghost"}
                aria-pressed={selected}
                onClick={() => setActiveSection(tab.id)}
              >
                {m(tab.label)}
              </Button>
            );
          })}
        </div>

        <DialogPanel>
          <div className="space-y-3">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.id} className="rounded-xl border border-border/70 bg-card/60 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent/70 text-foreground">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <h3 className="min-w-0 flex-1 text-sm font-semibold text-foreground">
                      {m(item.title)}
                    </h3>
                    {item.badge ? (
                      <Badge variant="secondary" size="sm">
                        {m(item.badge)}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {m(item.whatItIs)}
                  </p>
                  <div className="mt-2.5 rounded-lg bg-muted/50 px-3 py-2 text-xs leading-relaxed text-foreground/90">
                    <span className="font-medium text-foreground">
                      {gt("What happens if you use it: ")}
                    </span>
                    <span>{m(item.whatHappens)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </DialogPanel>

        <DialogFooter variant="bare">
          <Button size="sm" onClick={() => setOpen(false)}>
            <T>Got it</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
