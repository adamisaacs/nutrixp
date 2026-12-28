import {
  APP_VERSION, DEFAULT_CLOUD_USER, DEFAULT_WORKER_URL
} from './constants.js';
import {
  defaultSettings, ensureDay, getGarminPin, getLateMealCutoffMins, getLogicalTodayKey, normalizeImportedData, parseDateKey, parseLogicalMins, saveState, shiftDateKey, store
} from './store.js';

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

export function calcGarminCalibration() {
  const past = getGarminDayList(42, false).filter(d => Number.isFinite(d.totalCals) && d.totalCals > 500);
  const avgGarminBurn = past.length ? Math.round(past.reduce((a, d) => a + d.totalCals, 0) / past.length) : null;
  const activeDays = past.filter(d => Number.isFinite(d.activeCals) && d.activeCals >= 0);
  const avgActiveBurn = activeDays.length ? Math.round(activeDays.reduce((a, d) => a + d.activeCals, 0) / activeDays.length) : null;
  const ad = calcAdaptiveTdee();
  const personalOffset = (ad.ready && ad.tdee && avgGarminBurn && past.length >= 3) ? (ad.tdee - avgGarminBurn) : null;
  return {
    days: past.length,
    avgGarminBurn,
    avgActiveBurn,
    realTdee: ad.ready ? ad.tdee : null,
    personalOffset,
    ready: personalOffset !== null
  };
}

export function calcGarminStats() {
  const todayKey = getLogicalTodayKey();
  const past30 = getGarminDayList(30, false);
  const past7 = getGarminDayList(7, false);
  const all30 = getGarminDayList(30, true);
  const all7 = getGarminDayList(7, true);

  // NEAT Steps (completed past days only so partial today doesn't look like a drop)
  const st7List = past7.filter(d => Number.isFinite(d.steps) && d.steps > 0);
  const st30List = past30.filter(d => Number.isFinite(d.steps) && d.steps > 0);
  const steps7 = st7List.length ? Math.round(st7List.reduce((a, d) => a + d.steps, 0) / st7List.length) : null;
  const steps30 = st30List.length ? Math.round(st30List.reduce((a, d) => a + d.steps, 0) / st30List.length) : null;
  const neatDropPct = (steps7 !== null && steps30 && st7List.length >= 3 && st30List.length >= 7)
    ? Math.round(((steps7 - steps30) / steps30) * 100)
    : null;

  // Weekly Intensity Minutes (Sun-Sat current week, WHO standard: vigorous counts 2x)
  const todayD = parseDateKey(todayKey);
  const sunKey = shiftDateKey(todayKey, -todayD.getDay());
  let wkMod = 0, wkVig = 0, wkDays = 0;
  for (let i = 0; i <= todayD.getDay(); i++) {
    const dk = shiftDateKey(sunKey, i);
    const g = getDayGarmin(dk);
    if (g && (Number.isFinite(g.modMins) || Number.isFinite(g.vigMins))) {
      wkMod += Number(g.modMins) || 0;
      wkVig += Number(g.vigMins) || 0;
      wkDays++;
    }
  }
  const wkEqMins = wkMod + wkVig * 2;

  // HRV & RHR (includes today since overnight HRV & morning RHR are already recorded for today)
  const hrvAll = all30.filter(d => Number.isFinite(d.hrvAvg) && d.hrvAvg > 0);
  const hrv7List = all7.filter(d => Number.isFinite(d.hrvAvg) && d.hrvAvg > 0);
  const latestHrv = hrvAll.length ? hrvAll[hrvAll.length - 1] : null;
  const hrv7 = hrv7List.length ? Math.round(hrv7List.reduce((a, d) => a + d.hrvAvg, 0) / hrv7List.length) : null;
  const hrv30 = hrvAll.length ? Math.round(hrvAll.reduce((a, d) => a + d.hrvAvg, 0) / hrvAll.length) : null;

  const rhrAll = all30.filter(d => Number.isFinite(d.rhr) && d.rhr > 0);
  const rhr7List = all7.filter(d => Number.isFinite(d.rhr) && d.rhr > 0);
  const latestRhr = rhrAll.length ? rhrAll[rhrAll.length - 1] : null;
  const rhr7 = rhr7List.length ? Math.round(rhr7List.reduce((a, d) => a + d.rhr, 0) / rhr7List.length) : null;
  const rhr30 = rhrAll.length ? Math.round(rhrAll.reduce((a, d) => a + d.rhr, 0) / rhrAll.length) : null;

  // Fuel-to-Recovery (previous day meal timing, fueling status & high-activity fueling vs. next-morning HRV & RHR)
  const lateCutoffM = getLateMealCutoffMins();
  const earlyHrv = [], lateHrv = [], earlyRhr = [], lateRhr = [];
  const underHrv = [], hitHrv = [], overHrv = [], underRhr = [], hitRhr = [], overRhr = [];
  const hiFueledHrv = [], hiUnderHrv = [], hiFueledRhr = [], hiUnderRhr = [];
  const activeSamples = past30.map(x => Number(x.activeCals)).filter(v => Number.isFinite(v) && v > 0);
  const avgAct30 = activeSamples.length ? (activeSamples.reduce((a, b) => a + b, 0) / activeSamples.length) : 450;
  const hiActThresh = Math.max(400, avgAct30 * 1.12);

  for (const d of all30) {
    const hasHrv = Number.isFinite(d.hrvAvg) && d.hrvAvg > 0;
    const hasRhr = Number.isFinite(d.rhr) && d.rhr > 0;
    if (!hasHrv && !hasRhr) continue;
    const prevDk = shiftDateKey(d.date, -1);
    const entries = store.state.days[prevDk]?.modules?.nutrition?.entries || [];
    if (!entries.length) continue;

    let maxMin = -1;
    for (const e of entries) {
      const mins = parseLogicalMins(e.timestamp || e.time);
      if (mins !== null && mins > maxMin) maxMin = mins;
    }
    if (maxMin >= 0) {
      const isLate = maxMin >= lateCutoffM;
      if (hasHrv) (isLate ? lateHrv : earlyHrv).push(d.hrvAvg);
      if (hasRhr) (isLate ? lateRhr : earlyRhr).push(d.rhr);
    }

    const prevTot = calcDayNutrients(prevDk);
    const prevCalT = getEffectiveTarget('calories', prevDk);
    const prevProT = getEffectiveTarget('protein', prevDk);
    const calMin = Number(prevCalT?.min) || Math.round((Number(prevCalT?.target) || 2000) * 0.85);
    const calTgt = Number(prevCalT?.target) || 2000;
    const proMin = Number(prevProT?.min) || 60;
    const prevCal = prevTot.calories || 0;
    const prevPro = prevTot.protein || 0;

    if (prevCal > 300) {
      const isUnder = prevCal < calMin || prevPro < proMin;
      const isOver = prevCal > calTgt * 1.15;
      if (isUnder) {
        if (hasHrv) underHrv.push(d.hrvAvg);
        if (hasRhr) underRhr.push(d.rhr);
      } else if (isOver) {
        if (hasHrv) overHrv.push(d.hrvAvg);
        if (hasRhr) overRhr.push(d.rhr);
      } else {
        if (hasHrv) hitHrv.push(d.hrvAvg);
        if (hasRhr) hitRhr.push(d.rhr);
      }

      const prevG = getDayGarmin(prevDk);
      if (prevG && Number.isFinite(Number(prevG.activeCals)) && Number(prevG.activeCals) >= hiActThresh) {
        if (isUnder) {
          if (hasHrv) hiUnderHrv.push(d.hrvAvg);
          if (hasRhr) hiUnderRhr.push(d.rhr);
        } else {
          if (hasHrv) hiFueledHrv.push(d.hrvAvg);
          if (hasRhr) hiFueledRhr.push(d.rhr);
        }
      }
    }
  }
  const mean = arr => arr.length ? Math.round(arr.reduce((a, v) => a + v, 0) / arr.length) : null;

  return {
    totalSyncedDays: all30.length,
    steps7, steps30, st7Count: st7List.length, st30Count: st30List.length, neatDropPct,
    wkMod, wkVig, wkEqMins, wkDays,
    latestHrv, hrv7, hrv30, hrvCount: hrvAll.length,
    latestRhr, rhr7, rhr30, rhrCount: rhrAll.length,
    lateCutoffM,
    mealCorr: {
      earlyHrv: mean(earlyHrv), lateHrv: mean(lateHrv),
      earlyRhr: mean(earlyRhr), lateRhr: mean(lateRhr),
      earlyN: earlyHrv.length || earlyRhr.length,
      lateN: lateHrv.length || lateRhr.length
    },
    fuelCorr: {
      underHrv: mean(underHrv), hitHrv: mean(hitHrv), overHrv: mean(overHrv),
      underRhr: mean(underRhr), hitRhr: mean(hitRhr), overRhr: mean(overRhr),
      underN: underHrv.length || underRhr.length,
      hitN: hitHrv.length || hitRhr.length,
      overN: overHrv.length || overRhr.length
    },
    activityFuelCorr: {
      fueledHrv: mean(hiFueledHrv), underHrv: mean(hiUnderHrv),
      fueledRhr: mean(hiFueledRhr), underRhr: mean(hiUnderRhr),
      fueledN: hiFueledHrv.length || hiFueledRhr.length,
      underN: hiUnderHrv.length || hiUnderRhr.length,
      hiActThresh: Math.round(hiActThresh)
    }
  };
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

export async function saveCloudBackup() {
  const url = String(store.state?.settings?.garminWorkerUrl || DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const user = String(store.state?.settings?.cloudUser || DEFAULT_CLOUD_USER).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const pin = getGarminPin();
  if (!url) throw new Error('Enter your Cloudflare Worker URL in Settings first.');
  if (!user) throw new Error('Enter a Backup Username in Settings first.');
  if (!pin) throw new Error('Enter your Sync PIN in Settings first.');

  const resp = await fetch(`${url}/backup?user=${encodeURIComponent(user)}`, {
    method: 'POST',
    headers: {
      'X-Sync-Pin': pin,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      appVersion: APP_VERSION,
      data: store.state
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
  return { user: res.user || user, savedAt: store.state.settings.cloudLastBackup, bytes: res.bytes || 0 };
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
  const nextState = normalizeImportedData(incoming);
  nextState.settings.cloudUser = user;
  nextState.settings.garminWorkerUrl = url;
  if (res.savedAt) nextState.settings.cloudLastBackup = res.savedAt;
  store.state = nextState;
  store.currentDate = getLogicalTodayKey();
  const logicalNow = parseDateKey(store.currentDate);
  store.spendYear = logicalNow.getFullYear();
  store.spendMonth = logicalNow.getMonth();
  saveState();
  store.render(true);
  return { user: res.user || user, savedAt: res.savedAt || null, appVersion: res.appVersion || null };
}
