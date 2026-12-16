import type { EnvironmentId } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

export type RemoteHostToolsTab = "screenshot" | "files";

export interface OpenRemoteHostToolsRequest {
  readonly environmentId?: EnvironmentId;
  readonly tab?: RemoteHostToolsTab;
  readonly initialPath?: string;
}

type RemoteHostToolsListener = (request: OpenRemoteHostToolsRequest) => void;
type RemoteChatAttachmentListener = (file: File) => Promise<boolean> | boolean;
type RemoteChatPathInsertListener = (path: string) => boolean;
type ActiveComposerChangeListener = () => void;

const listeners = new Set<RemoteHostToolsListener>();
const chatAttachmentListeners = new Set<RemoteChatAttachmentListener>();
const chatPathInsertListeners = new Set<RemoteChatPathInsertListener>();
const activeComposerChangeListeners = new Set<ActiveComposerChangeListener>();

function notifyActiveComposerChange(): void {
  for (const listener of activeComposerChangeListeners) {
    listener();
  }
}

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

export function hasActiveRemoteChatComposer(): boolean {
  return chatAttachmentListeners.size > 0 || chatPathInsertListeners.size > 0;
}

function subscribeActiveRemoteChatComposer(listener: ActiveComposerChangeListener): () => void {
  activeComposerChangeListeners.add(listener);
  return () => {
    activeComposerChangeListeners.delete(listener);
  };
}

export function useHasActiveRemoteChatComposer(): boolean {
  return useSyncExternalStore(
    subscribeActiveRemoteChatComposer,
    hasActiveRemoteChatComposer,
    () => false,
  );
}

export function subscribeRemoteChatAttachment(listener: RemoteChatAttachmentListener): () => void {
  chatAttachmentListeners.add(listener);
  notifyActiveComposerChange();
  return () => {
    chatAttachmentListeners.delete(listener);
    notifyActiveComposerChange();
  };
}

export async function dispatchRemoteChatAttachment(file: File): Promise<boolean> {
  if (chatAttachmentListeners.size === 0) return false;
  // Deliver to the most recently mounted active composer.
  const latest = Array.from(chatAttachmentListeners).at(-1);
  if (!latest) return false;
  return Boolean(await latest(file));
}

export function subscribeRemoteChatPathInsert(listener: RemoteChatPathInsertListener): () => void {
  chatPathInsertListeners.add(listener);
  notifyActiveComposerChange();
  return () => {
    chatPathInsertListeners.delete(listener);
    notifyActiveComposerChange();
  };
}

export function dispatchRemoteChatPathInsert(path: string): boolean {
  if (chatPathInsertListeners.size === 0) return false;
  const latest = Array.from(chatPathInsertListeners).at(-1);
  if (!latest) return false;
  return latest(path);
}
