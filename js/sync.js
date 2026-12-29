import {
  APP_VERSION, DEFAULT_CLOUD_USER, DEFAULT_WORKER_URL
} from './constants.js';
import {
  defaultSettings, ensureDay, getGarminPin, getLateMealCutoffMins, getLogicalTodayKey, normalizeImportedData, parseDateKey, parseLogicalMins, saveState, shiftDateKey, store
} from './store.js';
import {
  exportAllPhotos, importAllPhotos
} from './photos.js';

// Garmin Watch helpers & analytics
export function getDayGarmin(dateKey) {
  const g = store.state?.days?.[dateKey]?.modules?.garmin;
  return (g && typeof g === 'object') ? g : null;
}

export function getGarminDayList(maxDays = 60, includeToday = true) {
  const todayKey = getLogicalTodayKey();
  const out = [];
  for (let i = maxDays - 1; i >= 0; i--) {
    const dk = shiftDateKey(todayKey, -i);
    if (!includeToday && dk >= todayKey) continue;
    const g = getDayGarmin(dk);
    if (g) out.push({ date: dk, ...g });
  }
  return out;
}

export async function syncGarminData(daysOverride = null) {
  const url = String(store.state?.settings?.garminWorkerUrl || DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const pin = getGarminPin();
  if (!url) throw new Error('Enter your Cloudflare Worker URL in Profile → Settings first.');
  if (!pin) throw new Error('Enter your Sync PIN in Profile → Settings first.');

  const days = Number(daysOverride || store.state?.settings?.garminSyncDays) || 14;
  const resp = await fetch(`${url}/?days=${days}`, {
    method: 'GET',
    headers: { 'X-Sync-Pin': pin }
  });
  let data = null;
  try { data = await resp.json(); } catch (_) {}
  if (!resp.ok || !data || data.error) {
    throw new Error((data && data.error) || `Sync failed (HTTP ${resp.status})`);
  }
  const incoming = data.days || {};
  let merged = 0;
  for (const [dk, g] of Object.entries(incoming)) {
    if (!g || typeof g !== 'object' || !Object.keys(g).length) continue;
    const dayObj = ensureDay(dk);
    dayObj.modules.garmin = { ...(dayObj.modules.garmin || {}), ...g };
    merged++;
  }
  if (!store.state.settings) store.state.settings = defaultSettings();
  store.state.settings.garminLastSync = data.syncedAt || new Date().toISOString();
  saveState();
  store.render(false);
  return { merged, syncedAt: store.state.settings.garminLastSync };
}

export async function saveCloudBackup({ includePhotos = true } = {}) {
  const url = String(store.state?.settings?.garminWorkerUrl || DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const user = String(store.state?.settings?.cloudUser || DEFAULT_CLOUD_USER).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const pin = getGarminPin();
  if (!url) throw new Error('Enter your Cloudflare Worker URL in Settings first.');
  if (!user) throw new Error('Enter a Backup Username in Settings first.');
  if (!pin) throw new Error('Enter your Sync PIN in Settings first.');

  const payloadData = { ...store.state };
  let photoCount = 0;
  if (includePhotos) {
    const activeIds = (store.state.ingredients || []).map(i => i.id);
    const photos = exportAllPhotos(activeIds);
    photoCount = Object.keys(photos).length;
    if (photoCount > 0) payloadData._ingredientPhotos = photos;
  }

  const resp = await fetch(`${url}/backup?user=${encodeURIComponent(user)}`, {
    method: 'POST',
    headers: {
      'X-Sync-Pin': pin,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      appVersion: APP_VERSION,
      data: payloadData
    })
  });
  let res = null;
  try { res = await resp.json(); } catch (_) {}
  if (!resp.ok || !res || res.error) {
    throw new Error((res && res.error) || `Cloud backup failed (HTTP ${resp.status})`);
  }
  if (!store.state.settings) store.state.settings = defaultSettings();
  store.state.settings.cloudUser = user;
  store.state.settings.garminWorkerUrl = url;
  store.state.settings.cloudLastBackup = res.savedAt || new Date().toISOString();
  saveState();
  return { user: res.user || user, savedAt: store.state.settings.cloudLastBackup, bytes: res.bytes || 0, photoCount };
}

export async function restoreCloudBackup() {
  const url = String(store.state?.settings?.garminWorkerUrl || DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const user = String(store.state?.settings?.cloudUser || DEFAULT_CLOUD_USER).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const pin = getGarminPin();
  if (!url) throw new Error('Enter your Cloudflare Worker URL in Settings first.');
  if (!user) throw new Error('Enter a Backup Username in Settings first.');
  if (!pin) throw new Error('Enter your Sync PIN in Settings first.');

  const resp = await fetch(`${url}/backup?user=${encodeURIComponent(user)}`, {
    method: 'GET',
    headers: { 'X-Sync-Pin': pin }
  });
  let res = null;
  try { res = await resp.json(); } catch (_) {}
  if (!resp.ok || !res || res.error) {
    throw new Error((res && res.error) || `Cloud restore failed (HTTP ${resp.status})`);
  }
  const incoming = (res.data && typeof res.data === 'object') ? res.data : res;
  const incomingPhotos = (incoming && incoming._ingredientPhotos && typeof incoming._ingredientPhotos === 'object')
    ? incoming._ingredientPhotos
    : (res.ingredientPhotos && typeof res.ingredientPhotos === 'object' ? res.ingredientPhotos : null);
  const nextState = normalizeImportedData(incoming);
  nextState.settings.cloudUser = user;
  nextState.settings.garminWorkerUrl = url;
  if (res.savedAt) nextState.settings.cloudLastBackup = res.savedAt;
  store.state = nextState;
  store.currentDate = getLogicalTodayKey();
  const logicalNow = parseDateKey(store.currentDate);
  store.spendYear = logicalNow.getFullYear();
  store.spendMonth = logicalNow.getMonth();
  let photoCount = 0;
  if (incomingPhotos) {
    photoCount = await importAllPhotos(incomingPhotos, false);
  }
  saveState();
  store.render(true);
  return { user: res.user || user, savedAt: res.savedAt || null, appVersion: res.appVersion || null, photoCount };
}
