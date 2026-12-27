import { APP_VERSION } from './constants.js';
import {
  store, saveState, normalizeImportedData, toDateKey,
  defaultSettings, getGarminPin, setGarminPin, syncGarminData, toast
} from './store.js';

export function syncSettingsInputs() {
  const st = store.state.settings || defaultSettings();
  const urlEl = document.getElementById('garminWorkerUrlInput');
  const pinEl = document.getElementById('garminPinInput');
  const daysEl = document.getElementById('garminSyncDaysSelect');
  if (urlEl) urlEl.value = st.garminWorkerUrl || '';
  if (pinEl) pinEl.value = getGarminPin();
  if (daysEl) daysEl.value = String(st.garminSyncDays || 14);
}

export function renderSettingsStatus() {
  const vp = document.getElementById('appVersionPill');
  if (vp) vp.textContent = `v${APP_VERSION}`;
  const bsp = document.getElementById('backupStatsPill');
  if (bsp) bsp.textContent = `${store.state.ingredients.length} ing · ${store.state.foods.length} foods`;

  const gPill = document.getElementById('garminSyncStatusPill');
  if (gPill) {
    const st = store.state.settings || {};
    if (!st.garminWorkerUrl) {
      gPill.textContent = 'Garmin not configured';
    } else if (st.garminLastSync) {
      const dt = new Date(st.garminLastSync);
      gPill.textContent = `Synced ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    } else {
      gPill.textContent = 'Ready to sync';
    }
  }
}

/* ==================== GARMIN WORKER SETTINGS ==================== */
function saveGarminSettingsFromInputs() {
  if (!store.state.settings) store.state.settings = defaultSettings();
  store.state.settings.garminWorkerUrl = (document.getElementById('garminWorkerUrlInput').value || '').trim().replace(/\/+$/, '');
  store.state.settings.garminSyncDays = Number(document.getElementById('garminSyncDaysSelect').value) || 14;
  setGarminPin(document.getElementById('garminPinInput').value || '');
  saveState();
}

document.getElementById('saveGarminSettingsBtn').addEventListener('click', () => {
  saveGarminSettingsFromInputs();
  store.render(false);
  toast('Garmin Worker settings saved');
});

document.getElementById('syncGarminNowBtn').addEventListener('click', async () => {
  saveGarminSettingsFromInputs();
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

/* ==================== BACKUP & RESTORE (JSON) ==================== */
document.getElementById('exportJsonBtn').addEventListener('click', () => {
  try {
    const blob = new Blob([JSON.stringify(store.state, null, 2)], { type: 'application/json' });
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
