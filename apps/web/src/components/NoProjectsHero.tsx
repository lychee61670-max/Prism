import { workspaceAreaProps } from "../lib/workspaceFocus";
import { T, useGT } from "gt-react";
import {
  ArrowRightIcon,
  BookOpenIcon,
  FolderPlusIcon,
  MessageSquareDashedIcon,
} from "lucide-react";

import { openCommandPalette } from "../commandPaletteBus";
import { isElectron } from "../env";
import { useScratchProject } from "../hooks/useScratchProject";
import { usePrimaryEnvironmentId } from "../state/environments";
import { Button } from "./ui/button";
import { SidebarInset } from "./ui/sidebar";
import { WorkspacePageHeader } from "./WorkspacePageHeader";
import { PrismWelcomeMark } from "./PrismWelcomeMark";
import { openBeginnerGuide } from "./beginner/beginnerGuideBus";

export function NoProjectsHero() {
  const gt = useGT();
  const contentArea = workspaceAreaProps("home", 1, gt("Home"));
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { scratchEnvironmentId, startScratchThread } = useScratchProject();
  const scratchTargetEnvironmentId = scratchEnvironmentId(primaryEnvironmentId);

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="scrollbar-gutter-both flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-muted/35">
        {/* The desktop window only moves where CSS opts in, so keep a titlebar strip. */}
        {isElectron ? <WorkspacePageHeader electron /> : null}
        <div className="flex flex-1 items-center justify-center p-5 sm:p-10">
          <section className="w-full max-w-4xl rounded-3xl border border-border/70 bg-background p-6 shadow-sm sm:p-10">
            <div className="flex flex-col items-center gap-6 pb-8 text-center sm:pb-10">
              <PrismWelcomeMark />
              <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                <T>What should we work on?</T>
              </h1>
              <p className="max-w-lg text-base leading-relaxed text-muted-foreground">
                {scratchTargetEnvironmentId === null
                  ? gt("Add a project to start your first thread.")
                  : gt("Add a project, or start without one.")}
              </p>
            </div>
            <div
              className={
                scratchTargetEnvironmentId === null
                  ? "mx-auto max-w-lg"
                  : "grid gap-4 sm:grid-cols-2"
              }
            >
              <article className="flex flex-col items-start gap-4 rounded-2xl border border-primary/20 bg-primary/5 p-6">
                <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <FolderPlusIcon className="size-6" aria-hidden />
                </span>
                <div className="flex-1 space-y-2">
                  <h2 className="text-lg font-semibold text-foreground">
                    <T>Add project</T>
                  </h2>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    <T>Open a folder and build on your existing work.</T>
                  </p>
                </div>
                <Button size="lg" onClick={() => openCommandPalette({ open: "add-project" })}>
                  <T>Add project</T>
                  <ArrowRightIcon className="size-4" aria-hidden />
                </Button>
              </article>
              {scratchTargetEnvironmentId === null ? null : (
                <article className="flex flex-col items-start gap-4 rounded-2xl border border-border bg-card p-6">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                    <MessageSquareDashedIcon className="size-6" aria-hidden />
                  </span>
                  <div className="flex-1 space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">
                      <T>Start without a project</T>
                    </h2>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      <T>Start a thread without connecting a project.</T>
                    </p>
                  </div>
                  <Button
                    size="lg"
                    variant="outline"
                    onClick={() => void startScratchThread(scratchTargetEnvironmentId)}
                  >
                    <T>Start without a project</T>
                    <ArrowRightIcon className="size-4" aria-hidden />
                  </Button>
                </article>
              )}
            </div>
            <div className="mt-6 flex justify-center border-t border-border/60 pt-5">
              <Button variant="ghost-muted" size="sm" onClick={() => openBeginnerGuide("start")}>
                <BookOpenIcon className="size-4" aria-hidden />
                <T>Feature guide (Git, Branches, PR)</T>
              </Button>
            </div>
          </section>
        </div>
      </div>
    </SidebarInset>
  );
}
