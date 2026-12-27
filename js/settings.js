import { APP_VERSION, DEFAULT_WORKER_URL, DEFAULT_CLOUD_USER } from './constants.js';
import {
  store, saveState, normalizeImportedData, toDateKey, getLogicalTodayKey,
  defaultSettings, getGarminPin, setGarminPin, syncGarminData,
  saveCloudBackup, restoreCloudBackup, openConfirm, toast
} from './store.js';

export function syncSettingsInputs() {
  const st = store.state.settings || defaultSettings();
  const userEl = document.getElementById('cloudUserInput');
  const urlEl = document.getElementById('garminWorkerUrlInput');
  const pinEl = document.getElementById('garminPinInput');
  const daysEl = document.getElementById('garminSyncDaysSelect');
  const cutoffEl = document.getElementById('dayCutoffHourSelect');
  if (userEl) userEl.value = st.cloudUser || DEFAULT_CLOUD_USER;
  if (urlEl) urlEl.value = st.garminWorkerUrl || DEFAULT_WORKER_URL;
  if (pinEl) pinEl.value = getGarminPin();
  if (daysEl) daysEl.value = String(st.garminSyncDays || 14);
  if (cutoffEl) cutoffEl.value = String(Number.isFinite(Number(st.dayCutoffHour)) ? Number(st.dayCutoffHour) : 4);
}

export function renderSettingsStatus() {
  const vp = document.getElementById('appVersionPill');
  if (vp) vp.textContent = `v${APP_VERSION}`;
  const bsp = document.getElementById('backupStatsPill');
  if (bsp) bsp.textContent = `${store.state.ingredients.length} ing · ${store.state.foods.length} foods`;

  const st = store.state.settings || {};
  const gPill = document.getElementById('garminSyncStatusPill');
  if (gPill) {
    if (!st.garminWorkerUrl) {
      gPill.textContent = 'Worker not configured';
    } else if (st.garminLastSync) {
      const dt = new Date(st.garminLastSync);
      gPill.textContent = `Garmin ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    } else {
      gPill.textContent = 'Ready to sync';
    }
  }

  const cPill = document.getElementById('cloudBackupStatusPill');
  if (cPill) {
    if (st.cloudLastBackup) {
      const dt = new Date(st.cloudLastBackup);
      cPill.textContent = `Backed up ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    } else {
      cPill.textContent = 'Not backed up yet';
    }
  }
}

/* ==================== CLOUDFLARE WORKER (BACKUP + GARMIN) ==================== */
function saveWorkerSettingsFromInputs() {
  if (!store.state.settings) store.state.settings = defaultSettings();
  const rawUser = (document.getElementById('cloudUserInput')?.value || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const rawUrl = (document.getElementById('garminWorkerUrlInput')?.value || '').trim().replace(/\/+$/, '');
  store.state.settings.cloudUser = rawUser || DEFAULT_CLOUD_USER;
  store.state.settings.garminWorkerUrl = rawUrl || DEFAULT_WORKER_URL;
  store.state.settings.garminSyncDays = Number(document.getElementById('garminSyncDaysSelect')?.value) || 14;
  setGarminPin(document.getElementById('garminPinInput')?.value || '');
  saveState();
}

document.getElementById('saveGarminSettingsBtn').addEventListener('click', () => {
  saveWorkerSettingsFromInputs();
  store.render(false);
  toast('Cloudflare settings saved');
});

document.getElementById('cloudSaveBackupBtn').addEventListener('click', async () => {
  saveWorkerSettingsFromInputs();
  const btn = document.getElementById('cloudSaveBackupBtn');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Saving...';
  try {
    const res = await saveCloudBackup();
    const kb = Math.max(1, Math.round((res.bytes || 0) / 1024));
    toast(`Cloud backup saved for "${res.user}" (${kb} KB)`);
    renderSettingsStatus();
  } catch (err) {
    toast(err.message || 'Cloud backup failed');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
});

document.getElementById('cloudRestoreBackupBtn').addEventListener('click', () => {
  saveWorkerSettingsFromInputs();
  const user = store.state.settings.cloudUser || DEFAULT_CLOUD_USER;
  const hasLocal = (store.state.ingredients?.length || 0) > 0 || (store.state.foods?.length || 0) > 0;
  const runRestore = async () => {
    const btn = document.getElementById('cloudRestoreBackupBtn');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Restoring...';
    try {
      const res = await restoreCloudBackup();
      toast(`Restored "${res.user}" (${store.state.ingredients.length} ing · ${store.state.foods.length} foods)`);
    } catch (err) {
      toast(err.message || 'Cloud restore failed');
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  };
  if (hasLocal) {
    openConfirm(
      'Restore from Cloud?',
      `Replaces this device's local NutriXP data with the latest cloud backup for "${user}".`,
      runRestore
    );
  } else {
    runRestore();
  }
});

document.getElementById('syncGarminNowBtn').addEventListener('click', async () => {
  saveWorkerSettingsFromInputs();
  const btn = document.getElementById('syncGarminNowBtn');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Syncing...';
  try {
    const res = await syncGarminData();
    toast(`Synced ${res.merged} day${res.merged === 1 ? '' : 's'} from Garmin`);
  } catch (err) {
    toast(err.message || 'Garmin sync failed');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
});

/* ==================== DAY CUTOFF HOUR ==================== */
const cutoffSel = document.getElementById('dayCutoffHourSelect');
if (cutoffSel) {
  cutoffSel.addEventListener('change', () => {
    if (!store.state.settings) store.state.settings = defaultSettings();
    const prevToday = getLogicalTodayKey();
    const nextHour = Math.max(0, Math.min(6, Number(cutoffSel.value) || 0));
    store.state.settings.dayCutoffHour = nextHour;
    const newToday = getLogicalTodayKey();
    if (store.currentDate === prevToday) {
      store.currentDate = newToday;
    }
    saveState();
    store.render(false);
    const label = nextHour === 0 ? '12:00 AM (Midnight)' : `${nextHour}:00 AM`;
    toast(`Day cutoff set to ${label}`);
  });
}

/* ==================== LOCAL BACKUP & RESTORE (JSON) ==================== */
document.getElementById('exportJsonBtn').addEventListener('click', () => {
  try {
    const blob = new Blob([JSON.stringify({ appVersion: APP_VERSION, exportedAt: new Date().toISOString(), ...store.state }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nutrixp-backup-${toDateKey(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('Backup JSON downloaded');
  } catch (_) {
    document.getElementById('pasteJsonArea').value = JSON.stringify(store.state);
    toast('JSON placed in text box below');
  }
});

document.getElementById('copyJsonBtn').addEventListener('click', () => {
  const str = JSON.stringify(store.state);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(str).then(() => toast('JSON copied to clipboard')).catch(() => fallbackCopy(str));
  } else {
    fallbackCopy(str);
  }
});

function fallbackCopy(text) {
  const area = document.getElementById('pasteJsonArea');
  area.value = text;
  area.focus();
  area.select();
  try { document.execCommand('copy'); toast('JSON copied to clipboard'); }
  catch (_) { toast('JSON placed in box — press Ctrl/Cmd+C'); }
}

document.getElementById('importJsonFileBtn').addEventListener('click', () => {
  document.getElementById('importJsonInput').click();
});

document.getElementById('importJsonInput').addEventListener('change', ev => {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      store.state = normalizeImportedData(JSON.parse(String(reader.result)));
      saveState();
      store.render(true);
      toast(`Restored ${store.state.ingredients.length} ingredients & ${store.state.foods.length} foods`);
    } catch (_) {
      toast('Could not parse JSON file');
    }
  };
  reader.readAsText(file);
  ev.target.value = '';
});

document.getElementById('restorePastedJsonBtn').addEventListener('click', () => {
  const raw = document.getElementById('pasteJsonArea').value.trim();
  if (!raw) { toast('Paste JSON data first'); return; }
  try {
    const parsed = JSON.parse(raw);
    store.state = normalizeImportedData(parsed);
    saveState();
    document.getElementById('pasteJsonArea').value = '';
    store.render(true);
    toast(`Restored ${store.state.ingredients.length} ingredients & ${store.state.foods.length} foods`);
  } catch (_) {
    toast('Invalid JSON — check what you pasted');
  }
});
