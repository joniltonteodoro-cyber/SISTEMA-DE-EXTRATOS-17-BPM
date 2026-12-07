export interface DirectoryHandleWritable {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
}

export interface FileHandleLike {
  createWritable: () => Promise<DirectoryHandleWritable>;
}

export interface DirectoryPickerHandle {
  name: string;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<DirectoryPickerHandle>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<FileHandleLike>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

export interface SavedPcFolderMeta {
  id: string;
  handle: DirectoryPickerHandle;
  folderName: string;
  selectedAt: string;
  lastSyncAt?: string;
  lastSyncFilesCount?: number;
}

const DB_NAME = 'pmmt_pc_storage_db';
const STORE_NAME = 'directory_handles';
const RECORD_KEY = 'active_pc_folder';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB.'));
  });
}

export async function getSavedPcFolder(): Promise<SavedPcFolderMeta | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(RECORD_KEY);
      req.onsuccess = () => resolve((req.result as SavedPcFolderMeta | undefined) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function savePcFolder(handle: DirectoryPickerHandle): Promise<SavedPcFolderMeta> {
  const meta: SavedPcFolderMeta = {
    id: RECORD_KEY,
    handle,
    folderName: handle.name || 'Pasta selecionada',
    selectedAt: new Date().toISOString(),
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(meta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return meta;
}

export async function updateSavedPcFolderSync(filesCount: number): Promise<SavedPcFolderMeta | null> {
  const existing = await getSavedPcFolder();
  if (!existing) return null;
  const updated: SavedPcFolderMeta = {
    ...existing,
    lastSyncAt: new Date().toISOString(),
    lastSyncFilesCount: filesCount,
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return updated;
}

export async function clearSavedPcFolder(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // non-blocking
  }
}

export async function ensureDirectoryReadWritePermission(
  handle: DirectoryPickerHandle,
  askIfPrompt: boolean
): Promise<boolean> {
  if (typeof handle.queryPermission === 'function') {
    const perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm === 'granted') return true;
    if (askIfPrompt && typeof handle.requestPermission === 'function') {
      const req = await handle.requestPermission({ mode: 'readwrite' });
      return req === 'granted';
    }
    return false;
  }
  return true;
}
