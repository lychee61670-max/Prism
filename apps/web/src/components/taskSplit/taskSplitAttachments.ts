import {
  ChatAttachmentId,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
  PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES,
  isProviderSendTurnSupportedImageMimeType,
  type ChatAttachment,
  type EnvironmentId,
} from "@t3tools/contracts";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { attachmentUploadError } from "@t3tools/client-runtime/state/attachment-uploads";
import { runAttachmentUploadCycle } from "@t3tools/client-runtime/state/attachments";
import * as Effect from "effect/Effect";

import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { attachmentEnvironment } from "../../state/attachments";
import { readPreparedConnection } from "../../state/session";
import { openPdf } from "../files/pdfDocument";
import type { TaskSplitAttachmentItem } from "./taskSplit.logic";

const MAX_EXTRACTED_TEXT_CHARS = 40_000;
const MAX_PDF_PAGES_TO_EXTRACT = 25;

const TEXT_FILE_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".json",
  ".yaml",
  ".yml",
  ".tex",
  ".py",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".html",
  ".css",
]);

function isTextFile(file: File): boolean {
  if (file.type.startsWith("text/") || file.type === "application/json") return true;
  const dot = file.name.lastIndexOf(".");
  if (dot === -1) return false;
  return TEXT_FILE_EXTENSIONS.has(file.name.slice(dot).toLowerCase());
}

function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image preview."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image preview."));
    reader.readAsDataURL(file);
  });
}

async function extractTextFromPdf(bytes: ArrayBuffer): Promise<string> {
  const loadingTask = openPdf(bytes);
  try {
    const pdf = await loadingTask.promise;
    const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES_TO_EXTRACT);
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (pageText.length > 0) {
        pages.push(pageText);
      }
    }
    const combined = pages.join("\n\n");
    return combined.slice(0, MAX_EXTRACTED_TEXT_CHARS);
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

export interface PreparedTaskSplitFile {
  readonly item: TaskSplitAttachmentItem;
  readonly rawFile: File;
}

export async function prepareTaskSplitFile(file: File): Promise<PreparedTaskSplitFile> {
  const id = randomUUID();
  if (isProviderSendTurnSupportedImageMimeType(file.type)) {
    if (file.size > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) {
      throw new Error(`"${file.name}" exceeds the 10 MB image limit.`);
    }
    const previewUrl = await readAsDataUrl(file).catch(() => undefined);
    return {
      rawFile: file,
      item: {
        id,
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        kind: "image",
        previewUrl,
      },
    };
  }

  if (isPdfFile(file)) {
    if (file.size > PROVIDER_SEND_TURN_MAX_FILE_BYTES) {
      throw new Error(`"${file.name}" exceeds the 50 MB file limit.`);
    }
    const bytes = await file.arrayBuffer();
    const extractedText = await extractTextFromPdf(bytes).catch(() => undefined);
    return {
      rawFile: file,
      item: {
        id,
        name: file.name,
        mimeType: "application/pdf",
        sizeBytes: file.size,
        kind: "pdf",
        ...(extractedText ? { extractedText } : {}),
      },
    };
  }

  if (isTextFile(file)) {
    if (file.size > PROVIDER_SEND_TURN_MAX_FILE_BYTES) {
      throw new Error(`"${file.name}" exceeds the 50 MB file limit.`);
    }
    const text = (await file.text()).slice(0, MAX_EXTRACTED_TEXT_CHARS);
    return {
      rawFile: file,
      item: {
        id,
        name: file.name,
        mimeType: file.type || "text/plain",
        sizeBytes: file.size,
        kind: "text",
        extractedText: text,
      },
    };
  }

  throw new Error(`Unsupported file "${file.name}". Upload text, Markdown, PDF, or images.`);
}

function putFileBytes(
  url: string,
  file: File,
  mimeType: string,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.setRequestHeader("Content-Type", mimeType || "application/octet-stream");
    const onAbort = () => {
      xhr.abort();
      reject(new DOMException("Upload aborted", "AbortError"));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    xhr.onload = () => {
      signal.removeEventListener("abort", onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Upload failed (${xhr.status}).`));
      }
    };
    xhr.onerror = () => {
      signal.removeEventListener("abort", onAbort);
      reject(new Error("Upload failed due to a network error."));
    };
    xhr.send(file);
  });
}

export async function uploadTaskSplitFileToEnvironment(input: {
  readonly environmentId: EnvironmentId;
  readonly item: TaskSplitAttachmentItem;
  readonly file: File;
}): Promise<ChatAttachment | null> {
  const connection = readPreparedConnection(input.environmentId);
  if (!connection) return null;

  const matchedImageMimeType =
    input.item.kind === "image"
      ? PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES.find(
          (supported) => supported === input.item.mimeType.toLowerCase(),
        )
      : undefined;

  const upload =
    input.item.kind === "image" && matchedImageMimeType
      ? {
          name: input.item.name,
          mimeType: matchedImageMimeType,
          sizeBytes: Math.max(1, input.item.sizeBytes),
        }
      : {
          type: "file" as const,
          name: input.item.name,
          mimeType: input.item.mimeType || "application/octet-stream",
          sizeBytes: Math.max(1, input.item.sizeBytes),
        };

  const result = await Effect.runPromise(
    runAttachmentUploadCycle({
      registry: appAtomRegistry,
      createUploadUrl: attachmentEnvironment.createUploadUrl,
      remove: attachmentEnvironment.remove,
      environmentId: input.environmentId,
      upload,
      resolveUploadUrl: (relativeUrl) => resolveAssetUrl(connection.httpBaseUrl, relativeUrl),
      transport: (url) =>
        Effect.tryPromise({
          try: (signal) => putFileBytes(url, input.file, upload.mimeType, signal),
          catch: attachmentUploadError,
        }),
    }),
  );

  if (result.status !== "uploaded") return null;

  if (input.item.kind === "image" && matchedImageMimeType) {
    return {
      type: "image",
      id: ChatAttachmentId.make(result.attachmentId),
      name: input.item.name,
      mimeType: matchedImageMimeType,
      sizeBytes: input.item.sizeBytes,
    };
  }
  return {
    type: "file",
    id: ChatAttachmentId.make(result.attachmentId),
    name: input.item.name,
    mimeType: upload.mimeType,
    sizeBytes: Math.max(1, input.item.sizeBytes),
  };
}
