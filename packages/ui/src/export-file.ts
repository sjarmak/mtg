/**
 * Export a generated text file (JSON or CSV) via the platform Share Sheet when
 * available (iOS WKWebView / Safari / mobile browsers) or a browser download
 * anchor otherwise.
 *
 * Uses narrow structural interfaces on `globalThis` because the workspace
 * tsconfig compiles without `lib: ["dom"]`.
 */

export type ExportFileOutcome = 'shared' | 'downloaded' | 'canceled' | 'unavailable';

interface FileCtorLike {
  new (parts: readonly string[], name: string, options?: { readonly type?: string }): unknown;
}

interface NavigatorShareLike {
  readonly share?: (data: {
    readonly title?: string;
    readonly text?: string;
    readonly files?: readonly unknown[];
  }) => Promise<void>;
  readonly canShare?: (data: { readonly files?: readonly unknown[] }) => boolean;
}

interface AnchorLike {
  download: string;
  href: string;
  click(): void;
}

interface DocumentLike {
  createElement(tag: string): unknown;
}

interface BlobCtorLike {
  new (parts: readonly string[], options?: { readonly type?: string }): unknown;
}

interface UrlLike {
  createObjectURL?: (blob: unknown) => string;
  revokeObjectURL?: (url: string) => void;
}

function isAbortError(cause: unknown): boolean {
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'name' in cause &&
    (cause as { readonly name?: unknown }).name === 'AbortError'
  );
}

function triggerDownload(filename: string, text: string, mimeType: string): boolean {
  const host = globalThis as {
    readonly document?: unknown;
    readonly Blob?: unknown;
    readonly URL?: unknown;
  };
  const doc = host.document;
  if (typeof doc !== 'object' || doc === null) return false;
  const createEl = (doc as { readonly createElement?: unknown }).createElement;
  if (typeof createEl !== 'function') return false;
  let made: unknown;
  try {
    made = (doc as DocumentLike).createElement('a');
  } catch {
    return false;
  }
  if (typeof made !== 'object' || made === null) return false;
  const partial = made as { download?: unknown; click?: unknown };
  if (typeof partial.download !== 'string' || typeof partial.click !== 'function') return false;
  const anchor = made as AnchorLike;

  const BlobCtor = host.Blob as BlobCtorLike | undefined;
  const urlApi = host.URL as UrlLike | undefined;
  if (
    typeof BlobCtor === 'function' &&
    typeof urlApi === 'object' &&
    urlApi !== null &&
    typeof urlApi.createObjectURL === 'function'
  ) {
    let objectUrl: string | null = null;
    try {
      const blob = new BlobCtor([text], { type: mimeType });
      objectUrl = urlApi.createObjectURL(blob);
      anchor.download = filename;
      anchor.href = objectUrl;
      anchor.click();
      return true;
    } catch {
      // Fall through to data: URL below.
    } finally {
      if (objectUrl !== null && typeof urlApi.revokeObjectURL === 'function') {
        try {
          urlApi.revokeObjectURL(objectUrl);
        } catch {
          // Ignore revoke failures on stubbed globals.
        }
      }
    }
  }

  try {
    anchor.download = filename;
    anchor.href = `data:${mimeType};charset=utf-8,${encodeURIComponent(text)}`;
    anchor.click();
    return true;
  } catch {
    return false;
  }
}

/**
 * Shares a text file via the Web Share API / iOS Share Sheet when supported,
 * falling back to a browser file download.
 */
export async function shareOrDownloadFile(options: {
  readonly filename: string;
  readonly content: string;
  readonly mimeType: string;
  readonly title?: string;
}): Promise<ExportFileOutcome> {
  const host = globalThis as {
    readonly navigator?: unknown;
    readonly File?: unknown;
  };
  const nav = host.navigator;
  if (typeof nav === 'object' && nav !== null) {
    const sharer = nav as NavigatorShareLike;
    const FileCtor = host.File as FileCtorLike | undefined;
    if (typeof sharer.share === 'function' && typeof FileCtor === 'function') {
      try {
        const file = new FileCtor([options.content], options.filename, { type: options.mimeType });
        const canShareFiles =
          typeof sharer.canShare === 'function' ? sharer.canShare({ files: [file] }) : false;
        if (canShareFiles) {
          await sharer.share({
            ...(options.title === undefined ? {} : { title: options.title }),
            files: [file],
          });
          return 'shared';
        }
      } catch (cause: unknown) {
        if (isAbortError(cause)) return 'canceled';
        // Fall through to download when share fails or is unsupported for files.
      }
    }
  }

  return triggerDownload(options.filename, options.content, options.mimeType) ? 'downloaded' : 'unavailable';
}

/** Sanitizes a label or code into a safe filename stem. */
export function safeFilenameStem(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'export';
}
