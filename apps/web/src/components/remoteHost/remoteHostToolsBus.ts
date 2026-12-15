import type { EnvironmentId } from "@t3tools/contracts";

export type RemoteHostToolsTab = "screenshot" | "files";

export interface OpenRemoteHostToolsRequest {
  readonly environmentId?: EnvironmentId;
  readonly tab?: RemoteHostToolsTab;
  readonly initialPath?: string;
}

type RemoteHostToolsListener = (request: OpenRemoteHostToolsRequest) => void;

const listeners = new Set<RemoteHostToolsListener>();

export function openRemoteHostTools(request: OpenRemoteHostToolsRequest = {}): void {
  for (const listener of listeners) {
    listener(request);
  }
}

export function subscribeRemoteHostTools(listener: RemoteHostToolsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
