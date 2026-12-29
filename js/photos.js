// IndexedDB-backed Ingredient Photo Store (WebP auto-compression + in-memory sync cache)
const DB_NAME = 'nutrixp_media_v1';
const DB_VERSION = 1;
const STORE_NAME = 'ing_photos';

const photoCache = new Map();
let dbPromise = null;

function openPhotoDb() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function initPhotoStore() {
  const db = await openPhotoDb();
  if (!db) return photoCache.size;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = req.result || [];
        for (const r of rows) {
          if (r && r.id && typeof r.dataUrl === 'string' && r.dataUrl.startsWith('data:image/')) {
            photoCache.set(r.id, r.dataUrl);
          }
        }
        resolve(photoCache.size);
      };
      req.onerror = () => resolve(photoCache.size);
    } catch (_) {
      resolve(photoCache.size);
    }
  });
}

export function getIngPhoto(ingId) {
  if (!ingId) return null;
  return photoCache.get(ingId) || null;
}

export function hasIngPhoto(ingId) {
  return !!getIngPhoto(ingId);
}

export async function saveIngPhoto(ingId, dataUrl) {
  if (!ingId || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return false;
  photoCache.set(ingId, dataUrl);
  try { navigator.storage?.persist?.(); } catch (_) {}
  const db = await openPhotoDb();
  if (!db) return true;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ id: ingId, dataUrl, updatedAt: Date.now() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

export async function deleteIngPhoto(ingId) {
  if (!ingId) return false;
  photoCache.delete(ingId);
  const db = await openPhotoDb();
  if (!db) return true;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ingId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

export function estimateDataUrlBytes(dataUrl) {
  if (typeof dataUrl !== 'string') return 0;
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return 0;
  const b64 = dataUrl.slice(idx + 1);
  const pad = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

export function exportAllPhotos(validIds = null) {
  const allow = Array.isArray(validIds) ? new Set(validIds) : null;
  const out = {};
  for (const [id, dataUrl] of photoCache.entries()) {
    if (allow && !allow.has(id)) continue;
    out[id] = dataUrl;
  }
  return out;
}

export async function importAllPhotos(photoMap, replace = false) {
  if (!photoMap || typeof photoMap !== 'object') return 0;
  const entries = Object.entries(photoMap).filter(
    ([id, url]) => typeof id === 'string' && id && typeof url === 'string' && url.startsWith('data:image/')
  );
  if (replace) photoCache.clear();
  for (const [id, url] of entries) {
    photoCache.set(id, url);
  }
  const db = await openPhotoDb();
  if (!db) return entries.length;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const os = tx.objectStore(STORE_NAME);
      if (replace) os.clear();
      const now = Date.now();
      for (const [id, dataUrl] of entries) {
        os.put({ id, dataUrl, updatedAt: now });
      }
      tx.oncomplete = () => resolve(entries.length);
      tx.onerror = () => resolve(entries.length);
    } catch (_) {
      resolve(entries.length);
    }
  });
}

export function getPhotoStats(validIds = null) {
  const allow = Array.isArray(validIds) ? new Set(validIds) : null;
  let count = 0;
  let bytes = 0;
  for (const [id, dataUrl] of photoCache.entries()) {
    if (allow && !allow.has(id)) continue;
    count++;
    bytes += estimateDataUrlBytes(dataUrl);
  }
  return { count, bytes, approxKB: Math.round(bytes / 1024) };
}

export function renderIngThumb(ingId, size = 18, extraClass = '') {
  const src = getIngPhoto(ingId);
  if (!src) return '';
  const cls = extraClass ? `ing-thumb ${extraClass}` : 'ing-thumb';
  const maxW = Math.round(size * 1.25);
  return `<img class="${cls}" src="${src}" alt="" height="${size}" style="height:${size}px;width:auto;max-width:${maxW}px;" loading="lazy" />`;
}

function getTrimBounds(img, origW, origH) {
  try {
    const probe = document.createElement('canvas');
    probe.width = origW;
    probe.height = origH;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    pctx.clearRect(0, 0, origW, origH);
    pctx.drawImage(img, 0, 0, origW, origH);
    const data = pctx.getImageData(0, 0, origW, origH).data;
    let minX = origW, minY = origH, maxX = -1, maxY = -1;
    for (let y = 0; y < origH; y++) {
      const rowOff = y * origW * 4;
      for (let x = 0; x < origW; x++) {
        if (data[rowOff + x * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX >= minX && maxY >= minY) {
      return { sx: minX, sy: minY, sw: maxX - minX + 1, sh: maxY - minY + 1 };
    }
  } catch (_) {}
  return { sx: 0, sy: 0, sw: origW, sh: origH };
}

export function compressImageFile(file, maxDim = 512, quality = 0.88) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error('No image selected')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format'));
      img.onload = () => {
        try {
          const origW = img.naturalWidth || img.width || 1;
          const origH = img.naturalHeight || img.height || 1;
          const { sx, sy, sw, sh } = getTrimBounds(img, origW, origH);
          const scale = Math.min(1, maxDim / Math.max(sw, sh));
          const width = Math.max(1, Math.round(sw * scale));
          const height = Math.max(1, Math.round(sh * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, width, height);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);

          let dataUrl = canvas.toDataURL('image/webp', quality);
          let format = 'WebP';
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/png');
            format = 'PNG';
          }
          resolve({
            dataUrl,
            width,
            height,
            format,
            bytes: estimateDataUrlBytes(dataUrl)
          });
        } catch (err) {
          reject(err);
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
