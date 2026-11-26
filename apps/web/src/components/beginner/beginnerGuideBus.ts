export type BeginnerGuideSection = "start" | "git" | "actions" | "safety";

type BeginnerGuideListener = (section: BeginnerGuideSection) => void;

const listeners = new Set<BeginnerGuideListener>();

export function openBeginnerGuide(section: BeginnerGuideSection = "start"): void {
  for (const listener of listeners) {
    listener(section);
  }
}

export function subscribeBeginnerGuide(listener: BeginnerGuideListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
