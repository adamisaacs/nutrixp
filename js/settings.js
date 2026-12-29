import { APP_VERSION, DEFAULT_WORKER_URL, DEFAULT_CLOUD_USER, APP_THEMES } from './constants.js';
import {
  store, saveState, getLogicalTodayKey, getLateMealCutoffMins, fmtLateCutoffLabel, defaultSettings, getGarminPin, setGarminPin, openConfirm, toast, applyTheme
} from './store.js';
import {
  syncGarminData, saveCloudBackup, restoreCloudBackup
} from './sync.js';
import {
  getPhotoStats
} from './photos.js';

export function syncSettingsInputs() {
  const st = store.state.settings || defaultSettings();
  const userEl = document.getElementById('cloudUserInput');
  const urlEl = document.getElementById('garminWorkerUrlInput');
  const pinEl = document.getElementById('garminPinInput');
  const daysEl = document.getElementById('garminSyncDaysSelect');
  const cutoffEl = document.getElementById('dayCutoffHourSelect');
  const lateEl = document.getElementById('lateMealCutoffSelect');
  if (userEl) userEl.value = st.cloudUser || DEFAULT_CLOUD_USER;
  if (urlEl) urlEl.value = st.garminWorkerUrl || DEFAULT_WORKER_URL;
  if (pinEl) pinEl.value = getGarminPin();
  if (daysEl) daysEl.value = String(st.garminSyncDays || 14);
  if (cutoffEl) cutoffEl.value = String(Number.isFinite(Number(st.dayCutoffHour)) ? Number(st.dayCutoffHour) : 4);
  if (lateEl) lateEl.value = String(getLateMealCutoffMins());
  const incPhotosChk = document.getElementById('cloudIncludePhotosChk');
  if (incPhotosChk) incPhotosChk.checked = st.backupIncludePhotos !== false;
  renderThemePicker();
}

function renderThemePicker() {
  const grid = document.getElementById('settingsThemeGrid');
  if (!grid) return;
  const activeId = store.state?.settings?.theme || 'midnight-emerald';
  const groups = [
    { key: 'dark',   label: 'Dark' },
    { key: 'light',  label: 'Light' },
    { key: 'unique', label: 'Unique' }
  ];
  grid.innerHTML = groups.map(g => {
    const list = APP_THEMES.filter(t => (t.category || 'dark') === g.key);
    return `
      <div class="theme-group">
        <div class="theme-group-label">${g.label} <span class="num" style="opacity:0.65;">(${list.length})</span></div>
        <div class="theme-grid">
          ${list.map(t => `
            <button type="button" class="theme-card${t.id === activeId ? ' active' : ''}" data-theme-pick="${t.id}" aria-pressed="${t.id === activeId}">
              <span class="theme-swatches">${t.swatches.map(c => `<span class="theme-dot" style="background:${c};"></span>`).join('')}</span>
              <span class="theme-name">${t.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }).join('');
  grid.querySelectorAll('[data-theme-pick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextId = btn.dataset.themePick;
      if (!store.state.settings) store.state.settings = defaultSettings();
      store.state.settings.theme = nextId;
      const picked = applyTheme(nextId);
      saveState();
      renderThemePicker();
      toast(`Theme: ${picked.name}`);
    });
  });
}

export function renderSettingsStatus() {
  renderThemePicker();
  const vp = document.getElementById('appVersionPill');
  if (vp) vp.textContent = `v${APP_VERSION}`;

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
      cPill.textContent = `${store.state.ingredients.length} ing · ${store.state.foods.length} foods`;
    }
  }

  const pLbl = document.getElementById('cloudIncludePhotosLabel');
  if (pLbl) {
    const activeIds = (store.state.ingredients || []).map(i => i.id);
    const ps = getPhotoStats(activeIds);
    pLbl.textContent = ps.count > 0
      ? `Include ingredient photos in backup (${ps.count} photo${ps.count === 1 ? '' : 's'} · ~${Math.max(1, ps.approxKB)} KB)`
      : 'Include ingredient photos in backup (0 saved)';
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

document.getElementById('cloudIncludePhotosChk')?.addEventListener('change', ev => {
  if (!store.state.settings) store.state.settings = defaultSettings();
  store.state.settings.backupIncludePhotos = !!ev.target.checked;
  saveState();
});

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
  const includePhotos = document.getElementById('cloudIncludePhotosChk')?.checked !== false;
  if (!store.state.settings) store.state.settings = defaultSettings();
  store.state.settings.backupIncludePhotos = includePhotos;
  saveState();
  try {
    const res = await saveCloudBackup({ includePhotos });
    const kb = Math.max(1, Math.round((res.bytes || 0) / 1024));
    const pNote = res.photoCount > 0 ? ` · ${res.photoCount} photo${res.photoCount === 1 ? '' : 's'}` : '';
    toast(`Cloud backup saved for "${res.user}" (${kb} KB${pNote})`);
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
    const prevState = hasLocal ? JSON.parse(JSON.stringify(store.state)) : null;
    try {
      const res = await restoreCloudBackup();
      const pNote = res.photoCount > 0 ? ` · ${res.photoCount} photo${res.photoCount === 1 ? '' : 's'}` : '';
      const msg = `Restored "${res.user}" (${store.state.ingredients.length} ing · ${store.state.foods.length} foods${pNote})`;
      if (prevState) {
        toast(msg, {
          duration: 7000,
          onUndo: () => {
            store.state = prevState;
            applyTheme();
            saveState();
            store.render(true);
            toast('Reverted cloud restore');
          }
        });
      } else {
        toast(msg);
      }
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

const lateMealSel = document.getElementById('lateMealCutoffSelect');
if (lateMealSel) {
  lateMealSel.addEventListener('change', () => {
    if (!store.state.settings) store.state.settings = defaultSettings();
    const nextMins = Math.max(1200, Math.min(1500, Number(lateMealSel.value) || 1380));
    store.state.settings.lateMealCutoffMins = nextMins;
    saveState();
    store.render(false);
    toast(`Late-meal cutoff set to ${fmtLateCutoffLabel(nextMins)}`);
  });
}
