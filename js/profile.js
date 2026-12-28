import { SCORED_NUTRIENTS, PROFILE_FIELDS, MEAS_FIELDS } from './constants.js';
import {
  store, saveState, getLogicalTodayKey, parseDateKey, shiftDateKey, fmtVal, fmtMoney, toast
} from './store.js';
import {
  hasDayLogs, calcDayNutrients, getCalorieScaleFactor, countBioGoals, countBioGoalsMet, calcStreak, calcMonthStats, calcAutoCaloriePlan, calcAdaptiveTdee, getTrackedWeights
} from './nutrition.js';
import {
  getDayGarmin, calcGarminCalibration, syncGarminData
} from './sync.js';

export function syncProfileInputs() {
  const p = store.state.profile;
  for (const [elId, key, fallback] of PROFILE_FIELDS) {
    const el = document.getElementById(elId);
    if (el) el.value = (p[key] !== undefined && p[key] !== null && p[key] !== '') ? p[key] : fallback;
  }

}


const GARMIN_TIPS = {
  burn: '<strong>Daily Burn (Watch):</strong> Total calories = resting BMR + active movement from 24/7 heart rate (even unlogged bike hops). Watch burn alone can be off 15–30%, so NutriXP calibrates it against your real 42-day weight-tracked TDEE.',
  steps: '<strong>Steps (NEAT):</strong> Measures your on-foot daily movement (walking at work, errands). Cycling undercounts steps, so this tracks whether your everyday walking quietly drops during a cut or tired week.',
  hrv: '<strong>Overnight HRV (ms):</strong> Heart Rate Variability measures how recovered your nervous system is overnight. Higher = more recovered; dipping below your personal balanced range flags fatigue, stress, or late-night eating.',
  rhr: '<strong>Resting Heart Rate (bpm):</strong> Your baseline overnight heart rate. A steady jump of +3–5 bpm above your normal average alongside low HRV is an early sign of recovery debt, under-fueling, or fighting off illness.',
  intensity: '<strong>Intensity Minutes:</strong> Passive cardio minutes your watch awards whenever your heart rate stays elevated (vigorous minutes count 2×). Tracks your progress toward the 150 min/week WHO cardiovascular benchmark without logging workouts.'
};

function renderProfileGarminCard() {
  const card = document.getElementById('profileGarminCard');
  if (!card) return;
  const g = getDayGarmin(store.currentDate);
  const hasUrl = !!(store.state?.settings?.garminWorkerUrl);
  if (!g && !hasUrl) {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');

  const isToday = store.currentDate === getLogicalTodayKey();
  const dateLbl = isToday ? 'Today' : parseDateKey(store.currentDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  if (!g) {
    card.innerHTML = `
      <div class="section-head" style="margin-bottom:6px;">
        <div class="section-title">⌚ Garmin Watch · ${dateLbl}</div>
        <button type="button" class="btn btn-primary" id="profileGarminQuickSyncBtn" style="height:28px;font-size:11.5px;padding:0 11px;">Sync Now</button>
      </div>
      <div style="font-size:12px;color:var(--text-muted);">No watch data synced for this date yet. Tap Sync Now to pull from Garmin.</div>
    `;
    const btn = document.getElementById('profileGarminQuickSyncBtn');
    if (btn) btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = 'Syncing...';
      try { const r = await syncGarminData(); toast(`Synced ${r.merged} day${r.merged === 1 ? '' : 's'} from Garmin`); }
      catch (e) { toast(e.message || 'Garmin sync failed'); }
      finally { btn.disabled = false; }
    });
    return;
  }

  const cal = calcGarminCalibration();
  const boxes = [];
  if (Number.isFinite(g.totalCals)) {
    const subParts = [];
    if (Number.isFinite(g.activeCals)) subParts.push(`${fmtVal(g.activeCals, 0)} active`);
    if (cal.ready) subParts.push(`Adj: ${fmtVal(g.totalCals + cal.personalOffset, 0)}`);
    boxes.push(`
      <div class="garmin-stat-box">
        <div class="garmin-stat-head">
          <span class="garmin-stat-label">Watch Burn</span>
          <button type="button" class="info-tip-btn" data-garmin-tip="burn" aria-label="Explain Watch Burn">?</button>
        </div>
        <div class="garmin-stat-val num" style="color:var(--sky);">${fmtVal(g.totalCals, 0)} <span style="font-size:11px;font-weight:600;color:var(--text-muted);">kcal</span></div>
        <div class="garmin-stat-sub num">${subParts.join(' · ') || 'Total daily burn'}</div>
      </div>
    `);
  }
  if (Number.isFinite(g.steps)) {
    boxes.push(`
      <div class="garmin-stat-box">
        <div class="garmin-stat-head">
          <span class="garmin-stat-label">Steps (NEAT)</span>
          <button type="button" class="info-tip-btn" data-garmin-tip="steps" aria-label="Explain Steps">?</button>
        </div>
        <div class="garmin-stat-val num">${fmtVal(g.steps, 0)}</div>
        <div class="garmin-stat-sub">On-foot movement</div>
      </div>
    `);
  }
  if (Number.isFinite(g.hrvAvg)) {
    const isLow = (g.hrvBalLow && g.hrvAvg < g.hrvBalLow) || g.hrvStatus === 'LOW';
    const isGood = g.hrvBalLow && g.hrvAvg >= g.hrvBalLow;
    const hrvCol = isLow ? '#fda4af' : isGood ? '#6ee7b7' : '#7dd3fc';
    const rangeTxt = (g.hrvBalLow && g.hrvBalHigh) ? `Balanced: ${g.hrvBalLow}–${g.hrvBalHigh} ms` : (g.hrvStatus || 'Overnight avg');
    boxes.push(`
      <div class="garmin-stat-box">
        <div class="garmin-stat-head">
          <span class="garmin-stat-label">Overnight HRV</span>
          <button type="button" class="info-tip-btn" data-garmin-tip="hrv" aria-label="Explain HRV">?</button>
        </div>
        <div class="garmin-stat-val num" style="color:${hrvCol};">${g.hrvAvg} <span style="font-size:11px;font-weight:600;color:var(--text-muted);">ms</span></div>
        <div class="garmin-stat-sub num">${rangeTxt}</div>
      </div>
    `);
  }
  if (Number.isFinite(g.rhr)) {
    boxes.push(`
      <div class="garmin-stat-box">
        <div class="garmin-stat-head">
          <span class="garmin-stat-label">Resting HR</span>
          <button type="button" class="info-tip-btn" data-garmin-tip="rhr" aria-label="Explain Resting HR">?</button>
        </div>
        <div class="garmin-stat-val num">${g.rhr} <span style="font-size:11px;font-weight:600;color:var(--text-muted);">bpm</span></div>
        <div class="garmin-stat-sub">Baseline recovery HR</div>
      </div>
    `);
  }
  if (Number.isFinite(g.modMins) || Number.isFinite(g.vigMins)) {
    const mod = g.modMins || 0, vig = g.vigMins || 0;
    const eq = mod + vig * 2;
    boxes.push(`
      <div class="garmin-stat-box">
        <div class="garmin-stat-head">
          <span class="garmin-stat-label">Intensity Min</span>
          <button type="button" class="info-tip-btn" data-garmin-tip="intensity" aria-label="Explain Intensity Minutes">?</button>
        </div>
        <div class="garmin-stat-val num" style="color:var(--txt-emerald);">${eq} <span style="font-size:11px;font-weight:600;color:var(--text-muted);">eq min</span></div>
        <div class="garmin-stat-sub num">${mod}m mod · ${vig}m vig (2×)</div>
      </div>
    `);
  }

  card.innerHTML = `
    <div class="section-head" style="margin-bottom:2px;">
      <div class="section-title">⌚ Garmin Watch · ${dateLbl}</div>
    </div>
    <div class="garmin-stat-grid">${boxes.join('')}</div>
    <div class="garmin-tip-banner hidden" id="profileGarminTipBanner"></div>
  `;

  let activeTip = null;
  const banner = document.getElementById('profileGarminTipBanner');
  card.querySelectorAll('[data-garmin-tip]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.garminTip;
      if (activeTip === key) {
        activeTip = null;
        banner.classList.add('hidden');
        banner.innerHTML = '';
      } else {
        activeTip = key;
        banner.innerHTML = GARMIN_TIPS[key] || '';
        banner.classList.remove('hidden');
      }
    });
  });
}

export function renderProfileDerived(totals) {
  const p = store.state.profile;
  renderProfileGarminCard();
  const plan = calcAutoCaloriePlan();
  const srcPill = document.getElementById('pfTdeeSourcePill');
  if (srcPill) srcPill.textContent = plan.sourceLabel;
  document.getElementById('pfTdeeVal').textContent = plan.tdee ? `${plan.tdee.toLocaleString()} kcal` : '— kcal';
  document.getElementById('pfRecVal').textContent = plan.rec ? `${plan.rec.toLocaleString()} kcal` : '— kcal';
  const autoPaceEl = document.getElementById('pfAutoPaceVal');
  if (autoPaceEl) {
    const pi = plan.paceInfo || { pace: 0, label: 'Maintain', absDelta: 0 };
    const pSign = pi.pace > 0 ? '+' : '';
    autoPaceEl.textContent = pi.pace === 0
      ? `${pi.label} (0 kcal/d)`
      : `${pi.label} (${pSign}${pi.pace} kcal/d · ${pi.absDelta.toFixed(1)} lb)`;
  }
  const tdeeSub = document.getElementById('pfTdeeBreakdown');
  if (tdeeSub) {
    if (!plan.ready) {
      tdeeSub.textContent = 'Enter height, age & weight (or sync 3+ Garmin days)';
    } else if (plan.tier === 'garmin-est') {
      tdeeSub.textContent = `Est. base ${plan.estBase.toLocaleString()} + ${plan.avgActive} Garmin 14d avg (add stats for exact BMR)`;
    } else if (plan.tier === 'calibrated') {
      tdeeSub.textContent = `BMR ${plan.bmr.toLocaleString()}${plan.avgActive !== null ? ` + ${plan.avgActive} Garmin` : ''} → Scale ${plan.adaptiveTdee.toLocaleString()}`;
    } else if (plan.tier === 'garmin') {
      tdeeSub.textContent = `BMR ${plan.bmr.toLocaleString()} + ${plan.avgActive} Garmin 14d avg`;
    } else {
      tdeeSub.textContent = `BMR ${plan.bmr.toLocaleString()} × 1.2 (sync 3+ Garmin days)`;
    }
  }
  const recSub = document.getElementById('pfRecBreakdown');
  if (recSub) {
    if (!plan.ready) {
      recSub.textContent = 'Auto-drives Daily & fuel macros';
    } else {
      const pi = plan.paceInfo || { pace: plan.pace || 0, label: 'Maintain' };
      const pSign = plan.pace > 0 ? '+' : '';
      recSub.textContent = plan.pace === 0
        ? `${pi.label} · Live on Daily`
        : `${pi.label} (${pSign}${plan.pace} kcal/d) · Live on Daily`;
    }
  }
  renderWeightLogPanel();

  // Signed weight progress bar
  const { startWeight: sw, currentWeight: cw } = getTrackedWeights();
  const gw = Number(p.goalWeight) || 0;
  document.getElementById('wtStartLabel').textContent = sw ? `${fmtVal(sw, 1)} lb` : 'Start';
  document.getElementById('wtCurrentLabel').textContent = cw ? `${fmtVal(cw, 1)} lb` : '—';
  document.getElementById('wtGoalLabel').textContent = gw ? `${fmtVal(gw, 1)} lb` : 'Goal';
  let wtPct = 0;
  const remEl = document.getElementById('wtRemainingText');
  if (cw > 0 && gw > 0) {
    const remaining = Math.abs(gw - cw);
    const totalDelta = gw - sw;
    if (remaining < 0.1) {
      wtPct = 100;
      remEl.textContent = 'Goal weight reached!';
    } else if (Math.abs(totalDelta) < 0.1) {
      wtPct = 0;
      remEl.textContent = `${remaining.toFixed(1)} lb to ${gw > cw ? 'gain' : 'lose'} (set Start Weight to track %)`;
    } else {
      const rawProgress = (cw - sw) / totalDelta;
      wtPct = Math.min(100, Math.max(0, rawProgress * 100));
      if (rawProgress < 0) {
        const movedAway = Math.abs(cw - sw).toFixed(1);
        remEl.textContent = `Moving away from goal (${movedAway} lb from start) · ${remaining.toFixed(1)} lb to ${gw > cw ? 'gain' : 'lose'}`;
      } else {
        remEl.textContent = `${remaining.toFixed(1)} lb to ${gw > cw ? 'gain' : 'lose'} (${Math.round(wtPct)}%)`;
      }
    }
  } else {
    remEl.textContent = 'Set current & goal weight to track progress.';
  }
  document.getElementById('wtProgressFill').style.width = `${wtPct}%`;

  // Evergreen Main Bio summary inside Body Profile card
  const bioWtEl = document.getElementById('bioCurWeight');
  const bioDeltaEl = document.getElementById('bio7dDelta');
  const bioTargetEl = document.getElementById('bioDailyTarget');
  const bioPaceEl = document.getElementById('bioPaceLabel');
  if (bioWtEl) bioWtEl.textContent = cw > 0 ? `${fmtVal(cw, 1)} lb` : '—';
  if (bioTargetEl) bioTargetEl.textContent = plan.rec ? `${plan.rec.toLocaleString()} kcal` : '—';
  if (bioPaceEl) {
    const pi = plan.paceInfo || { pace: 0, label: 'Maintain' };
    bioPaceEl.textContent = pi.pace === 0 ? 'Maintain' : `${pi.label} (${pi.pace > 0 ? '+' : ''}${pi.pace})`;
  }
  if (bioDeltaEl) {
    const wtLogs = [...(store.state.weightLogs || [])]
      .filter(w => Number.isFinite(w.weight) && w.weight > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (wtLogs.length >= 2) {
      const latest = wtLogs[wtLogs.length - 1];
      const cut7 = shiftDateKey(latest.date, -7);
      let ref = wtLogs[0];
      for (const w of wtLogs) {
        if (w.date <= cut7) ref = w;
      }
      if (ref.date !== latest.date) {
        const d = latest.weight - ref.weight;
        const sign = d > 0 ? '+' : '';
        bioDeltaEl.textContent = `${sign}${d.toFixed(1)} lb`;
        bioDeltaEl.style.color = Math.abs(d) < 0.2 ? 'var(--text-muted)' : (gw > 0 && ((gw < cw && d < 0) || (gw > cw && d > 0)) ? 'var(--emerald)' : 'var(--sky)');
      } else {
        bioDeltaEl.textContent = '—';
        bioDeltaEl.style.color = 'var(--text-muted)';
      }
    } else {
      bioDeltaEl.textContent = '—';
      bioDeltaEl.style.color = 'var(--text-muted)';
    }
  }

  // Date-aware overview cards
  const todayKey = getLogicalTodayKey();
  const yestKey = shiftDateKey(todayKey, -1);
  const intakePrefix = store.currentDate === todayKey
    ? "Today's"
    : store.currentDate === yestKey
      ? "Yesterday's"
      : parseDateKey(store.currentDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  document.getElementById('ovIntakeLabel').textContent = `${intakePrefix} Intake & Bio Score`;

  const bio = countBioGoals(totals, hasDayLogs(store.currentDate));
  const streak = calcStreak();
  const curD = parseDateKey(getLogicalTodayKey());
  const ms = calcMonthStats(curD.getFullYear(), curD.getMonth());
  document.getElementById('ovTodayCals').textContent = `${fmtVal(totals.calories, 0)} kcal`;
  document.getElementById('ovBioScore').textContent = `${bio.minMet} (${bio.goalMet}) / ${bio.total} min (goal)`;
  document.getElementById('ovStreak').textContent = `${streak} ${streak === 1 ? 'day' : 'days'}`;
  document.getElementById('ovMtdSpend').textContent = fmtMoney(ms.totalCost);
  document.getElementById('ovCostPer1k').textContent = ms.costPer1k > 0 ? `${fmtMoney(ms.costPer1k)} / 1,000 kcal` : 'Add container prices to track';

}

PROFILE_FIELDS.forEach(([elId, key]) => {
  const el = document.getElementById(elId);
  if (!el) return;
  el.addEventListener('input', ev => {
    store.state.profile[key] = ev.target.value;
    saveState();
    store.render(false);
  });
});

let activeMeasTipKey = null;
document.querySelectorAll('[data-meas-tip]').forEach(btn => {
  btn.addEventListener('click', () => {
    const k = btn.dataset.measTip;
    const banner = document.getElementById('measTipBanner');
    if (activeMeasTipKey === k) {
      activeMeasTipKey = null;
      banner.classList.add('hidden');
      document.querySelectorAll('[data-meas-tip]').forEach(b => b.classList.remove('active'));
      return;
    }
    activeMeasTipKey = k;
    const info = MEAS_FIELDS.find(m => m.key === k);
    document.querySelectorAll('[data-meas-tip]').forEach(b => b.classList.toggle('active', b.dataset.measTip === k));
    banner.innerHTML = info ? info.tip : '';
    banner.classList.remove('hidden');
  });
});

export function renderWeightLogPanel() {
  const allLogs = [...(store.state.weightLogs || [])].sort((a, b) => a.date.localeCompare(b.date));
  const wtLogs = allLogs.filter(w => Number.isFinite(w.weight) && w.weight > 0);
  const dateInp = document.getElementById('wlDateInput');
  if (dateInp && !dateInp.value) dateInp.value = store.currentDate;
  const wtInp = document.getElementById('wlWeightInput');
  if (wtInp && !wtInp.value && wtLogs.length) wtInp.placeholder = `Last: ${wtLogs[wtLogs.length - 1].weight} lb`;

  document.getElementById('wtLogCountPill').textContent = `${allLogs.length} ${allLogs.length === 1 ? 'entry' : 'entries'}`;
  const ad = calcAdaptiveTdee();
  const box = document.getElementById('adaptiveTdeeBox');
  const info = document.getElementById('adaptiveTdeeInfo');
  const activePill = document.getElementById('adaptiveActivePill');

  if (ad.ready) {
    box.classList.remove('locked');
    if (activePill) activePill.classList.remove('hidden');
    const rateSign = ad.weeklyRate >= 0 ? '+' : '';
    info.innerHTML = `
      <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:baseline;">
        <div><div class="stat-label">Real Adaptive TDEE</div><div class="stat-val num" style="color:var(--emerald);">${ad.tdee.toLocaleString()} kcal</div></div>
        <div><div class="stat-label">Real Rec. Goal</div><div class="stat-val num" style="color:var(--sky);">${ad.rec.toLocaleString()} kcal</div></div>
        <div><div class="stat-label">Trend / Rate</div><div class="num" style="font-size:13px;font-weight:700;color:var(--text);">${fmtVal(ad.ewma, 1)} lb <span style="color:var(--text-muted);">(${rateSign}${ad.weeklyRate.toFixed(2)} lb/wk)</span></div></div>
      </div>
      <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">${ad.spanDays}d regression · ${ad.foodDays} full food days (avg ${ad.avgCals.toLocaleString()} kcal)${ad.filteredOut ? ` · ${ad.filteredOut} partial skipped` : ''}${ad.etaText ? ` · Goal ETA: ${ad.etaText}` : ''}</div>
    `;
  } else {
    box.classList.add('locked');
    if (activePill) activePill.classList.add('hidden');
    info.innerHTML = `
      <div style="font-weight:700;color:var(--text);margin-bottom:2px;">Real Adaptive TDEE (collecting data)</div>
      <div>Needs 2+ weigh-ins spanning 7+ days and 4+ logged food days — currently <strong class="num">${ad.count}</strong> weigh-in${ad.count === 1 ? '' : 's'}, <strong class="num">${ad.spanDays}</strong>d span, <strong class="num">${ad.foodDays}</strong> food day${ad.foodDays === 1 ? '' : 's'}.${ad.ewma ? ` Trend: <strong class="num">${fmtVal(ad.ewma, 1)} lb</strong>.` : ''}</div>
    `;
  }

  const recent = allLogs.slice(-10).reverse();
  const chipsEl = document.getElementById('wtLogChips');
  if (recent.length === 0) {
    chipsEl.innerHTML = '';
  } else {
    chipsEl.innerHTML = recent.map(w => {
      const dLbl = parseDateKey(w.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const parts = [];
      if (Number.isFinite(w.weight) && w.weight > 0) parts.push(`<strong>${fmtVal(w.weight, 1)} lb</strong>`);
      MEAS_FIELDS.forEach(m => {
        if (Number.isFinite(w[m.key]) && w[m.key] > 0) parts.push(`<span>${m.short} ${fmtVal(w[m.key], 1)}"</span>`);
      });
      return `<span class="wt-chip num"><span>${dLbl}</span>${parts.join('<span style="opacity:.45;">·</span>')}<button type="button" class="stamp-del" data-del-wt="${w.date}" title="Remove entry">×</button></span>`;
    }).join('');
    chipsEl.querySelectorAll('[data-del-wt]').forEach(btn => {
      btn.addEventListener('click', () => {
        const delDate = btn.dataset.delWt;
        const idx = store.state.weightLogs.findIndex(x => x.date === delDate);
        if (idx < 0) return;
        const removed = JSON.parse(JSON.stringify(store.state.weightLogs[idx]));
        store.state.weightLogs.splice(idx, 1);
        saveState();
        store.render(false);
        toast('Body log removed', {
          undoLabel: 'Undo',
          onUndo: () => {
            if (!store.state.weightLogs.some(x => x.date === removed.date)) {
              store.state.weightLogs.splice(Math.min(idx, store.state.weightLogs.length), 0, JSON.parse(JSON.stringify(removed)));
              store.state.weightLogs.sort((a, b) => a.date.localeCompare(b.date));
            }
            saveState();
            store.render(false);
            toast('Body log restored');
          }
        });
      });
    });
  }
}

document.getElementById('logWeightBtn').addEventListener('click', () => {
  const dk = document.getElementById('wlDateInput').value || store.currentDate;
  const rawWt = document.getElementById('wlWeightInput').value.trim();
  const wt = rawWt !== '' ? Number(rawWt) : null;
  if (wt !== null && (!Number.isFinite(wt) || wt < 40 || wt > 700)) {
    toast('Enter a valid weight in lb');
    document.getElementById('wlWeightInput').focus();
    return;
  }
  const enteredMeas = {};
  for (const m of MEAS_FIELDS) {
    const rv = document.getElementById(m.inputId).value.trim();
    if (rv !== '') {
      const n = Number(rv);
      if (!Number.isFinite(n) || n < 5 || n > 90) {
        toast(`Enter a valid ${m.label.toLowerCase()} in inches`);
        document.getElementById(m.inputId).focus();
        return;
      }
      enteredMeas[m.key] = Math.round(n * 10) / 10;
    }
  }
  if (wt === null && Object.keys(enteredMeas).length === 0) {
    toast('Enter weight or at least one measurement');
    document.getElementById('wlWeightInput').focus();
    return;
  }

  const idx = store.state.weightLogs.findIndex(x => x.date === dk);
  const target = idx >= 0 ? store.state.weightLogs[idx] : { date: dk };
  if (wt !== null) target.weight = Math.round(wt * 10) / 10;
  Object.assign(target, enteredMeas);
  if (idx < 0) store.state.weightLogs.push(target);
  store.state.weightLogs.sort((a, b) => a.date.localeCompare(b.date));

  if (wt !== null) {
    const wtOnly = store.state.weightLogs.filter(x => Number.isFinite(x.weight) && x.weight > 0);
    const newest = wtOnly[wtOnly.length - 1];
    if (newest && newest.date === dk) {
      store.state.profile.currentWeight = target.weight;
      if (!store.state.profile.startWeight) store.state.profile.startWeight = target.weight;
      syncProfileInputs();
    }
  }
  document.getElementById('wlWeightInput').value = '';
  MEAS_FIELDS.forEach(m => { document.getElementById(m.inputId).value = ''; });
  saveState();
  store.render(false);
  const summary = [];
  if (wt !== null) summary.push(`${fmtVal(target.weight, 1)} lb`);
  Object.keys(enteredMeas).forEach(k => {
    const mf = MEAS_FIELDS.find(x => x.key === k);
    if (mf) summary.push(`${mf.label} ${fmtVal(enteredMeas[k], 1)}"`);
  });
  toast(`Logged ${summary.join(' · ')} (${parseDateKey(dk).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})`);
});



store.syncProfileInputs = syncProfileInputs;
