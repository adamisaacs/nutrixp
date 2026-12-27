import {
  NUTRIENTS, NUTRIENT_MAP, SCORED_NUTRIENTS,
  ACHIEVEMENTS, resolveEvergreenTier, PROFILE_FIELDS, MEAS_FIELDS
} from './constants.js';
import {
  store, saveState, normalizeImportedData,
  toDateKey, parseDateKey, shiftDateKey,
  fmtVal, fmtMoney, hasDayLogs, calcDayNutrients, calcDayCost,
  getEffectiveTarget, getCalorieScaleFactor, isGoalMet, countBioGoalsMet, calcStreak, calcMonthStats,
  calcMifflin, calcAdaptiveTdee, defaultSettings, getGarminPin, setGarminPin, getDayGarmin, calcGarminCalibration, syncGarminData, toast
} from './store.js';

export function syncProfileInputs() {
  const p = store.state.profile;
  for (const [elId, key, fallback] of PROFILE_FIELDS) {
    const el = document.getElementById(elId);
    if (el) el.value = (p[key] !== undefined && p[key] !== null && p[key] !== '') ? p[key] : fallback;
  }

  const st = store.state.settings || defaultSettings();
  const urlEl = document.getElementById('garminWorkerUrlInput');
  const pinEl = document.getElementById('garminPinInput');
  const daysEl = document.getElementById('garminSyncDaysSelect');
  if (urlEl) urlEl.value = st.garminWorkerUrl || '';
  if (pinEl) pinEl.value = getGarminPin();
  if (daysEl) daysEl.value = String(st.garminSyncDays || 14);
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

  const isToday = store.currentDate === toDateKey(new Date());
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
        <div class="garmin-stat-val num" style="color:#6ee7b7;">${eq} <span style="font-size:11px;font-weight:600;color:var(--text-muted);">eq min</span></div>
        <div class="garmin-stat-sub num">${mod}m mod · ${vig}m vig (2×)</div>
      </div>
    `);
  }

  card.innerHTML = `
    <div class="section-head" style="margin-bottom:2px;">
      <div class="section-title">⌚ Garmin Watch · ${dateLbl}</div>
      <span style="font-size:11px;color:var(--sky);">Tap ? to explain</span>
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
  const { tdee, rec } = calcMifflin();
  document.getElementById('pfTdeeVal').textContent = tdee ? `${tdee.toLocaleString()} kcal` : '— kcal';
  document.getElementById('pfRecVal').textContent = rec ? `${rec.toLocaleString()} kcal` : '— kcal';
  document.getElementById('useRecGoalBtn').disabled = !rec;
  renderWeightLogPanel();

  // Signed weight progress bar
  const cw = Number(p.currentWeight) || 0;
  const gw = Number(p.goalWeight) || 0;
  const sw = Number(p.startWeight) || cw;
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

  // Date-aware overview cards
  const todayKey = toDateKey(new Date());
  const yestKey = shiftDateKey(todayKey, -1);
  const intakePrefix = store.currentDate === todayKey
    ? "Today's"
    : store.currentDate === yestKey
      ? "Yesterday's"
      : parseDateKey(store.currentDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  document.getElementById('ovIntakeLabel').textContent = `${intakePrefix} Intake & Bio Score`;

  const bioMet = countBioGoalsMet(totals, hasDayLogs(store.currentDate));
  const streak = calcStreak();
  const curD = new Date();
  const ms = calcMonthStats(curD.getFullYear(), curD.getMonth());
  document.getElementById('ovTodayCals').textContent = `${fmtVal(totals.calories, 0)} kcal`;
  document.getElementById('ovBioScore').textContent = `${bioMet} / ${SCORED_NUTRIENTS.length} daily goals met`;
  document.getElementById('ovStreak').textContent = `${streak} ${streak === 1 ? 'day' : 'days'}`;
  document.getElementById('ovMtdSpend').textContent = fmtMoney(ms.totalCost);
  document.getElementById('ovCostPer1k').textContent = ms.costPer1k > 0 ? `${fmtMoney(ms.costPer1k)} / 1,000 kcal` : 'Add container prices to track';

  // Evergreen Achievements
  let totalLogEntries = 0;
  let quickLogCount = 0;
  let daysLogged = 0;
  let daysPerfectBio = 0;
  let daysMacroAll = 0;
  let daysFrugal = 0;
  const dayKeys = Object.keys(store.state.days).sort();
  const dayTotalsCache = {};
  const calHitDates = [];
  for (const dk of dayKeys) {
    const entries = (store.state.days[dk]?.modules?.nutrition?.entries) || [];
    totalLogEntries += entries.length;
    if (!entries.length) continue;
    daysLogged++;
    for (const e of entries) { if (e.isQuick) quickLogCount++; }
    const dt = calcDayNutrients(dk);
    dayTotalsCache[dk] = dt;
    if (countBioGoalsMet(dt, true) === SCORED_NUTRIENTS.length) daysPerfectBio++;
    const macroKeys = ['calories', 'protein', 'totalCarbs', 'totalFat'];
    if (macroKeys.every(k => isGoalMet(NUTRIENT_MAP[k], dt[k] || 0, getEffectiveTarget(k), true))) {
      daysMacroAll++;
    }
    const calMet = isGoalMet(NUTRIENT_MAP.calories, dt.calories || 0, store.state.targets.calories || NUTRIENT_MAP.calories, true);
    if (calMet) calHitDates.push(dk);
    const dayCost = calcDayCost(dk);
    if ((dt.calories || 0) >= 1500 && dayCost > 0 && dayCost <= 15) daysFrugal++;
  }
  let bestStreak = streak;
  let runStreak = 0;
  let prevHitDate = null;
  for (const dk of calHitDates) {
    if (prevHitDate && shiftDateKey(prevHitDate, 1) === dk) runStreak++;
    else runStreak = 1;
    if (runStreak > bestStreak) bestStreak = runStreak;
    prevHitDate = dk;
  }

  const ctx = {
    ingCount: store.state.ingredients.length,
    foodCount: store.state.foods.length,
    totalLogEntries,
    quickLogCount,
    daysLogged,
    daysPerfectBio,
    daysMacroAll,
    daysFrugal,
    weighInCount: (store.state.weightLogs || []).length,
    bestStreak,
    daysHit: key => {
      const nu = NUTRIENT_MAP[key];
      const t = getEffectiveTarget(key);
      let c = 0;
      for (const dk of Object.keys(dayTotalsCache)) {
        if (isGoalMet(nu, dayTotalsCache[dk][key] || 0, t, true)) c++;
      }
      return c;
    }
  };

  let totalTiers = 0;
  let activeCount = 0;
  const achItems = ACHIEVEMENTS.map(a => {
    const val = a.progress(ctx);
    const { tier, prevGoal, nextGoal } = resolveEvergreenTier(val, a.tiers, a.step);
    if (tier > 0) { totalTiers += tier; activeCount++; }
    const span = Math.max(1, nextGoal - prevGoal);
    const pct = Math.min(100, Math.max(0, ((val - prevGoal) / span) * 100));
    const tierCls = tier >= 7 ? ' unlocked tier-mythic'
      : tier >= 5 ? ' unlocked tier-gold'
      : tier >= 3 ? ' unlocked tier-sky'
      : tier >= 1 ? ' unlocked'
      : '';
    const badgeTxt = tier > 0 ? `Lv.${tier} · Next ${nextGoal}${a.unit}` : `Next ${nextGoal}${a.unit}`;
    return { a, val, tier, nextGoal, pct, tierCls, badgeTxt };
  });

  document.getElementById('achGrid').innerHTML = achItems.map(({ a, val, nextGoal, pct, tierCls, badgeTxt }) => `
    <div class="ach-tile${tierCls}">
      <div class="ach-top">
        <div class="ach-icon">${a.icon}</div>
        <div class="ach-name-wrap">
          <div class="ach-name">${a.name}</div>
          <span class="ach-tier-badge num">${badgeTxt}</span>
        </div>
      </div>
      <div class="ach-desc">${a.desc(nextGoal)}</div>
      <div class="ach-prog-track"><div class="ach-prog-fill" style="width:${pct}%;"></div></div>
      <div class="num" style="font-size:10px;color:var(--text-dim);margin-top:3px;text-align:right;">${val.toLocaleString()} / ${nextGoal.toLocaleString()}${a.unit}</div>
    </div>
  `).join('');
  document.getElementById('achCountPill').textContent = `Lv.${totalTiers} Total · ${activeCount}/${ACHIEVEMENTS.length}`;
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

PROFILE_FIELDS.forEach(([elId, key]) => {
  document.getElementById(elId).addEventListener('input', ev => {
    store.state.profile[key] = ev.target.value;
    saveState();
    renderProfileDerived(calcDayNutrients(store.currentDate));
  });
});

// Set default startWeight only on blur (never on first keystroke)
document.getElementById('pfWeight').addEventListener('blur', () => {
  const p = store.state.profile;
  const cw = Number(p.currentWeight);
  if ((!p.startWeight || Number(p.startWeight) <= 0) && Number.isFinite(cw) && cw > 0) {
    p.startWeight = String(cw);
    document.getElementById('pfStartWeight').value = p.startWeight;
    saveState();
    renderProfileDerived(calcDayNutrients(store.currentDate));
  }
});

document.getElementById('useRecGoalBtn').addEventListener('click', () => {
  const { rec } = calcMifflin();
  if (!rec) return;
  if (!store.state.targets.calories) store.state.targets.calories = { min: 2000, target: rec, warn: null, max: null };
  store.state.targets.calories.target = rec;
  saveState();
  const sf = getCalorieScaleFactor();
  toast(`Calorie goal set to ${rec.toLocaleString()} kcal (nutrients scaled ${sf.toFixed(2)}×)`);
  store.render(false);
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
  const useBtn = document.getElementById('useAdaptiveGoalBtn');

  if (ad.ready) {
    box.classList.remove('locked');
    useBtn.classList.remove('hidden');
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
    useBtn.classList.add('hidden');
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
        store.state.weightLogs = store.state.weightLogs.filter(x => x.date !== btn.dataset.delWt);
        saveState();
        store.render(false);
        toast('Body log removed');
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

document.getElementById('useAdaptiveGoalBtn').addEventListener('click', () => {
  const ad = calcAdaptiveTdee();
  if (!ad.ready || !ad.rec) return;
  if (!store.state.targets.calories) store.state.targets.calories = { min: 2000, target: ad.rec, warn: null, max: null };
  store.state.targets.calories.target = ad.rec;
  store.state.targets.calories.min = Math.max(1200, ad.rec - 300);
  saveState();
  store.render(false);
  const sf = getCalorieScaleFactor();
  toast(`Real TDEE goal set to ${ad.rec.toLocaleString()} kcal (nutrients scaled ${sf.toFixed(2)}×)`);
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

store.syncProfileInputs = syncProfileInputs;
