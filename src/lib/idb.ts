export const DB_NAME = 'lumacast-assets';
const STORE = 'assets';
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('Browser storage is not available'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open media storage'));
  });
  return dbPromise;
}

export async function putAsset(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not store media'));
    tx.onabort = () => reject(tx.error ?? new Error('Media storage was interrupted'));
  });
}

export async function getAsset(id: string): Promise<Blob | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result as Blob | undefined);
    req.onerror = () => reject(req.error ?? new Error('Could not read media'));
  });
}

export async function deleteAsset(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not delete media'));
  });
}

export async function clearAssets(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not clear media'));
  });
}

export const DEMO_ASSETS: Record<string, string> = {
  wide: 'studio-wide.jpg',
  skyline: 'skyline.jpg',
  guest: 'guest.jpg',
  virtual: 'virtual-studio.jpg',
};

const imageCache = new Map<string, HTMLImageElement>();
let assetBaseUrl: string | null = null;

function assetBase(): string {
  if (assetBaseUrl !== null) return assetBaseUrl;
  const base = import.meta.env.BASE_URL || './';
  assetBaseUrl = base.endsWith('/') ? base : `${base}/`;
  return assetBaseUrl;
}

export function getDemoImage(key: string): HTMLImageElement | undefined {
  const file = DEMO_ASSETS[key];
  if (!file) return undefined;
  const existing = imageCache.get(file);
  if (existing?.complete && existing.naturalWidth > 0) return existing;
  if (!existing) {
    const img = new Image();
    img.decoding = 'async';
    img.src = `${assetBase()}demo/${file}`;
    imageCache.set(file, img);
  }
  return undefined;
}

export function preloadDemoImages(): void {
  for (const key of Object.keys(DEMO_ASSETS)) getDemoImage(key);
}

export function clearMediaRuntime(): void {
  for (const img of imageCache.values()) img.src = '';
  imageCache.clear();
  assetBaseUrl = null;
}