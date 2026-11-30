import { T3Wordmark } from "./T3Wordmark";

export function PrismWelcomeMark() {
  return (
    <div aria-hidden="true" className="flex flex-col items-center gap-3">
      <span className="flex size-14 items-center justify-center rounded-2xl border border-primary/15 bg-primary/8 text-primary shadow-xs">
        <T3Wordmark className="size-8" />
      </span>
      <span className="text-xs font-semibold tracking-widest text-muted-foreground">{"PRISM"}</span>
    </div>
  );
}
