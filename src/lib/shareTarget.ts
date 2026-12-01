import {
  composeSharedText,
  ensureShareableMimeType,
} from '../../shared/shareHelpers.ts';
import type { PendingShareBatch } from '../types/chat.ts';

const DB_NAME = 'local_dialog_share_v1';
const DB_VERSION = 1;
const STORE_NAME = 'shares';
const SHARE_TTL_MS = 30 * 60 * 1000;

interface StoredShareRecord {
  id: string;
  createdAt: number;
  title?: string;
  text?: string;
  url?: string;
  files?: unknown[];
}

export type SystemShareOutcome = 'shared' | 'cancelled' | 'unsupported' | 'error';

function openShareDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export async function consumeIncomingShares(): Promise<PendingShareBatch> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return { texts: [], files: [] };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openShareDatabase();
    const records = await new Promise<StoredShareRecord[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getAllReq = store.getAll();
      let items: StoredShareRecord[] = [];

      getAllReq.onsuccess = () => {
        items = Array.isArray(getAllReq.result)
          ? (getAllReq.result as StoredShareRecord[])
          : [];
        store.clear();
      };

      tx.oncomplete = () => resolve(items);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB read failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB read aborted'));
    });

    const cutoff = Date.now() - SHARE_TTL_MS;
    const validRecords = records
      .filter(
        (rec) =>
          rec &&
          typeof rec.createdAt === 'number' &&
          rec.createdAt >= cutoff,
      )
      .sort((a, b) => a.createdAt - b.createdAt);

    const texts: string[] = [];
    const files: File[] = [];

    for (const rec of validRecords) {
      const composed = composeSharedText({
        title: rec.title,
        text: rec.text,
        url: rec.url,
      });
      if (composed) {
        texts.push(composed);
      }
      if (Array.isArray(rec.files)) {
        for (const item of rec.files) {
          if (item instanceof File) {
            files.push(item);
          } else if (item instanceof Blob) {
            files.push(
              new File([item], `shared-file-${Date.now()}`, {
                type: item.type || 'application/octet-stream',
              }),
            );
          }
        }
      }
    }

    return { texts, files };
  } catch {
    return { texts: [], files: [] };
  } finally {
    db?.close();
  }
}

export function consumeUrlShareFallback(): PendingShareBatch | null {
  if (typeof window === 'undefined') return null;

  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  const hasShareParams =
    pathname === '/share-target' ||
    params.has('share-target') ||
    params.has('title') ||
    params.has('text') ||
    params.has('url');

  if (!hasShareParams) {
    return null;
  }

  const composed = composeSharedText({
    title: params.get('title'),
    text: params.get('text'),
    url: params.get('url'),
  });

  params.delete('share-target');
  params.delete('title');
  params.delete('text');
  params.delete('url');

  const nextPath = pathname === '/share-target' ? '/' : pathname;
  const nextSearch = params.toString();
  const nextUrl = `${nextPath}${nextSearch ? `?${nextSearch}` : ''}`;
  window.history.replaceState({}, '', nextUrl);

  if (!composed) {
    return null;
  }

  return { texts: [composed], files: [] };
}

export function normalizeFileForSystemShare(file: File): File {
  const resolvedType = ensureShareableMimeType(file.name, file.type);
  if (file.type === resolvedType) {
    return file;
  }
  return new File([file], file.name, {
    type: resolvedType,
    lastModified: file.lastModified,
  });
}

export function canSystemShareFile(file?: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function') {
    return false;
  }
  if (!file) {
    return true;
  }
  try {
    return navigator.canShare({
      files: [normalizeFileForSystemShare(file)],
    });
  } catch {
    return false;
  }
}

export function shareFileViaSystem(file: File): Promise<SystemShareOutcome> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return Promise.resolve('unsupported');
  }

  const normalized = normalizeFileForSystemShare(file);
  if (typeof navigator.canShare === 'function') {
    try {
      if (!navigator.canShare({ files: [normalized] })) {
        return Promise.resolve('unsupported');
      }
    } catch {
      return Promise.resolve('unsupported');
    }
  }

  return navigator
    .share({
      files: [normalized],
      title: normalized.name,
    })
    .then(
      () => 'shared' as const,
      (err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled' as const;
        }
        return 'error' as const;
      },
    );
}

export function canSystemShareText(): boolean {
  return (
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  );
}

export function shareTextViaSystem(text: string): Promise<SystemShareOutcome> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return Promise.resolve('unsupported');
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return Promise.resolve('error');
  }

  return navigator.share({ text: trimmed }).then(
    () => 'shared' as const,
    (err: unknown) => {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled' as const;
      }
      return 'error' as const;
    },
  );
}
