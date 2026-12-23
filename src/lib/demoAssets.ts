type DemoAssetKey = 'wide' | 'skyline' | 'guest' | 'virtual';

const assetFiles: Record<DemoAssetKey, string> = {
  wide: 'studio-wide.jpg',
  skyline: 'skyline.jpg',
  guest: 'guest.jpg',
  virtual: 'virtual-set.jpg',
};

const images = new Map<DemoAssetKey, HTMLImageElement>();
const loading = new Map<DemoAssetKey, Promise<HTMLImageElement | null>>();

function baseUrl(): string {
  const base = import.meta.env.BASE_URL || './';
  return base.endsWith('/') ? base : `${base}/`;
}

export function loadDemoAsset(key: DemoAssetKey): Promise<HTMLImageElement | null> {
  const existing = images.get(key);
  if (existing && existing.complete && existing.naturalWidth > 0) return Promise.resolve(existing);
  const pending = loading.get(key);
  if (pending) return pending;

  if (typeof Image === 'undefined') return Promise.resolve(null);
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      images.set(key, img);
      loading.delete(key);
      resolve(img);
    };
    img.onerror = () => {
      loading.delete(key);
      resolve(null);
    };
    img.src = `${baseUrl()}demo/${assetFiles[key]}`;
  });
  loading.set(key, promise);
  return promise;
}

export function getDemoImage(key: DemoAssetKey): HTMLImageElement | null {
  const existing = images.get(key);
  if (existing && existing.complete && existing.naturalWidth > 0) return existing;
  void loadDemoAsset(key);
  return null;
}

export function preloadDemoAssets(): void {
  (Object.keys(assetFiles) as DemoAssetKey[]).forEach((key) => void loadDemoAsset(key));
}
