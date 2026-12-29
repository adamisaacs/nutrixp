import { NUTRIENTS, NUTRIENT_MAP, SCORED_NUTRIENTS, MEAS_FIELDS } from './constants.js';
import { renderAnalysisTab, renderChartLab } from './analysis.js';
import { renderSpendingTab } from './spending.js';
import {
  store, saveState, toDateKey, getDayCutoffHour, getLogicalTodayKey, parseLogicalMins, parseDateKey, shiftDateKey, fmtDateLabel, fmtTime12, fmtVal, fmtMoney, esc, renderIcon, normalizeQty, syncSvgDimensions, getLateMealCutoffMins, fmtLateCutoffLabel
} from './store.js';
import {
  hasDayLogs, isDayIncomplete, getDayEntries, calcDayNutrients, calcDayCost, getEntryNutrients, getEntryCost, getNutrientDenom, getEffectiveTarget, countBioGoals, countBioGoalsMet, computeWeightEwmaSeries, calcAdaptiveTdee
} from './nutrition.js';
import {
  getDayGarmin
} from './sync.js';

let hmMetric = 'bio';
let hmSelectedDate = null;
let timingMetric = 'protein';

document.querySelectorAll('[data-hm-metric]').forEach(btn => {
  btn.addEventListener('click', () => {
    hmMetric = btn.dataset.hmMetric || 'bio';
    renderTrendsTab();
  });
});

document.querySelectorAll('[data-timing-metric]').forEach(btn => {
  btn.addEventListener('click', () => {
    timingMetric = btn.dataset.timingMetric === 'protein' ? 'protein' : 'calories';
    renderTrendsTab();
  });
});


const TRENDS_SUBTAB_ORDER = ['food', 'weight', 'spending', 'heatmap', 'timing', 'analysis', 'charts', 'recaps'];

function updateTrendsSubArrows() {
  const idx = TRENDS_SUBTAB_ORDER.indexOf(store.trendsSubTab);
  const prev = document.getElementById('trendsSubPrevBtn');
  const next = document.getElementById('trendsSubNextBtn');
  if (prev) prev.disabled = idx <= 0;
  if (next) next.disabled = idx < 0 || idx >= TRENDS_SUBTAB_ORDER.length - 1;
}

function switchTrendsSubTab(subName) {
  if (!TRENDS_SUBTAB_ORDER.includes(subName)) return;
  store.trendsSubTab = subName;
  renderTrendsTab();
  const activeBtn = document.querySelector(`[data-trends-subtab="${subName}"]`);
  if (activeBtn && activeBtn.scrollIntoView) {
    activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

document.querySelectorAll('[data-trends-subtab]').forEach(btn => {
  btn.addEventListener('click', () => switchTrendsSubTab(btn.dataset.trendsSubtab));
});
document.getElementById('trendsSubPrevBtn')?.addEventListener('click', () => {
  const idx = TRENDS_SUBTAB_ORDER.indexOf(store.trendsSubTab);
  if (idx > 0) switchTrendsSubTab(TRENDS_SUBTAB_ORDER[idx - 1]);
});
document.getElementById('trendsSubNextBtn')?.addEventListener('click', () => {
  const idx = TRENDS_SUBTAB_ORDER.indexOf(store.trendsSubTab);
  if (idx >= 0 && idx < TRENDS_SUBTAB_ORDER.length - 1) switchTrendsSubTab(TRENDS_SUBTAB_ORDER[idx + 1]);
});

document.querySelectorAll('[data-trend-range]').forEach(btn => {
  btn.addEventListener('click', () => {
    store.state.ui.trendsRange = Number(btn.dataset.trendRange) || 7;
    saveState();
    renderTrendsTab();
  });
});

document.querySelectorAll('[data-wt-range]').forEach(btn => {
  btn.addEventListener('click', () => {
    const raw = btn.dataset.wtRange;
    store.wtChartRange = raw === 'all' ? 'all' : (Number(raw) || 90);
    renderTrendsTab();
  });
});

document.querySelectorAll('[data-recap-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    store.recapMode = btn.dataset.recapMode === 'month' ? 'month' : 'week';
    renderTrendsTab();
  });
});

function populateTrendSelect() {
  const sel = document.getElementById('trendNutrientSelect');
  if (sel.options.length > 0) return;
  [
    { label: 'Macros & Label Fats/Carbs', key: 'macro' },
    { label: 'FDA Label Vitamins & Minerals', key: 'micro' }
  ].forEach(grp => {
    const og = document.createElement('optgroup');
    og.label = grp.label;
    NUTRIENTS.filter(n => n.group === grp.key).forEach(n => {
      const o = document.createElement('option');
      o.value = n.key; o.textContent = `${n.label} (${n.unit})`;
      og.appendChild(o);
    });
    sel.appendChild(og);
  });
  sel.addEventListener('change', renderTrendsTab);
}

function renderWeightTrendChart() {
  const svg = document.getElementById('weightTrendSvg');
  const shell = document.getElementById('weightChartShell');
  const statsEl = document.getElementById('wtTrendStats');
  const emptyEl = document.getElementById('wtTrendEmptyNote');
  const adPill = document.getElementById('wtTrendAdaptivePill');
  if (!svg || !shell) return;

  document.querySelectorAll('[data-wt-range]').forEach(btn => {
    const v = btn.dataset.wtRange === 'all' ? 'all' : Number(btn.dataset.wtRange);
    btn.classList.toggle('active', v === store.wtChartRange);
  });

  const ad = calcAdaptiveTdee();
  adPill.textContent = ad.ready ? `Real TDEE: ${ad.tdee.toLocaleString()} kcal` : 'Real TDEE: collecting data';

  const wtLogs = [...(store.state.weightLogs || [])]
    .filter(w => Number.isFinite(w.weight) && w.weight > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const { map: ewmaMap, latestTrend } = computeWeightEwmaSeries(wtLogs, 21);

  // Filter to selected long-term window
  let visible = wtLogs;
  if (store.wtChartRange !== 'all' && wtLogs.length > 0) {
    const endRef = wtLogs[wtLogs.length - 1].date > store.currentDate ? wtLogs[wtLogs.length - 1].date : store.currentDate;
    const startCutoff = shiftDateKey(endRef, -(store.wtChartRange - 1));
    visible = wtLogs.filter(w => w.date >= startCutoff);
  }

  const latestWt = wtLogs.length ? wtLogs[wtLogs.length - 1].weight : null;
  const trendDelta = visible.length >= 2
    ? (ewmaMap[visible[visible.length - 1].date] - ewmaMap[visible[0].date])
    : null;
  const rangeLbl = store.wtChartRange === 'all' ? 'All-Time' : `${store.wtChartRange}D`;

  statsEl.innerHTML = `
    <div class="stat-tile"><div class="stat-label">21D EWMA Trend</div><div class="stat-val num" style="color:var(--txt-amber);">${latestTrend ? fmtVal(latestTrend, 1) + ' lb' : '—'}</div></div>
    <div class="stat-tile"><div class="stat-label">Latest Weigh-In</div><div class="stat-val num">${latestWt ? fmtVal(latestWt, 1) + ' lb' : '—'}</div></div>
    <div class="stat-tile"><div class="stat-label">${rangeLbl} Trend Δ</div><div class="stat-val num" style="color:var(--sky);">${trendDelta !== null ? `${trendDelta >= 0 ? '+' : ''}${trendDelta.toFixed(1)} lb` : '—'}</div></div>
    <div class="stat-tile"><div class="stat-label">Weekly Rate</div><div class="stat-val num" style="color:var(--emerald);">${ad.ready ? `${ad.weeklyRate >= 0 ? '+' : ''}${ad.weeklyRate.toFixed(2)} lb/wk` : 'Locked'}</div></div>
  `;

  // Body Measurements Summary card
  renderBodyMeasurementsSummary();

  if (visible.length === 0) {
    svg.innerHTML = '';
    emptyEl.textContent = 'No weigh-ins in this range yet. Log your weight on the Profile tab to plot your 21-day EWMA trend and unlock Real Adaptive TDEE.';
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  const { W, H } = syncSvgDimensions(svg, shell, 800, 255);
  const padL = 48, padR = 18, padT = 18, padB = 30;
  const innerW = Math.max(100, W - padL - padR);
  const innerH = Math.max(80, H - padT - padB);

  const vals = visible.flatMap(w => [w.weight, ewmaMap[w.date]]);
  const minV = Math.floor(Math.min(...vals) - 1);
  const maxV = Math.ceil(Math.max(...vals) + 1);
  const spanV = Math.max(2, maxV - minV);

  const startMs = parseDateKey(visible[0].date).getTime();
  const endMs = parseDateKey(visible[visible.length - 1].date).getTime();
  const spanMs = Math.max(86400000, endMs - startMs);
  const xAtMs = ms => visible.length === 1 ? (padL + innerW / 2) : (padL + ((ms - startMs) / spanMs) * innerW);
  const yAt = v => padT + innerH - ((v - minV) / spanV) * innerH;

  let grid = '';
  for (let s = 0; s <= 4; s++) {
    const v = minV + (spanV / 4) * s;
    const y = yAt(v);
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/><text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--chart-axis)" font-size="10.5">${v.toFixed(1)}</text>`;
  }

  const pts = visible.map(w => {
    const ms = parseDateKey(w.date).getTime();
    const x = xAtMs(ms);
    const yRaw = yAt(w.weight);
    const ew = ewmaMap[w.date];
    const yEw = yAt(ew);
    const short = parseDateKey(w.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return { ...w, x, yRaw, ew, yEw, short };
  });

  const rawLine = pts.length >= 2 ? `<polyline fill="none" stroke="rgba(56,189,248,0.38)" stroke-width="1.5" stroke-dasharray="3 3" points="${pts.map(p => `${p.x.toFixed(1)},${p.yRaw.toFixed(1)}`).join(' ')}"/>` : '';
  const ewmaLine = pts.length >= 2 ? `<polyline fill="none" stroke="#fbbf24" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${pts.map(p => `${p.x.toFixed(1)},${p.yEw.toFixed(1)}`).join(' ')}"/>` : '';

  const maxTicks = Math.max(2, Math.floor(innerW / 72));
  const tickStep = Math.max(1, Math.ceil(pts.length / maxTicks));
  const dots = pts.map((p, i) => {
    const showLbl = i === 0 || i === pts.length - 1 || (i % tickStep === 0 && (pts.length - 1 - i) >= Math.ceil(tickStep / 2));
    const lbl = showLbl ? `<text x="${p.x.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--chart-axis)" font-size="10">${p.short}</text>` : '';
    return `
      <g class="wt-pt" data-idx="${i}" style="cursor:pointer;">
        <circle cx="${p.x.toFixed(1)}" cy="${p.yRaw.toFixed(1)}" r="13" fill="transparent"/>
        <circle cx="${p.x.toFixed(1)}" cy="${p.yRaw.toFixed(1)}" r="4.2" fill="#38bdf8" stroke="var(--bg-card)" stroke-width="1.5"/>
        <circle cx="${p.x.toFixed(1)}" cy="${p.yEw.toFixed(1)}" r="3" fill="#fbbf24" stroke="var(--bg-card)" stroke-width="1.2"/>
        ${lbl}
      </g>
    `;
  }).join('');

  svg.innerHTML = grid + rawLine + ewmaLine + dots;

  const tip = document.getElementById('weightTooltip');
  svg.querySelectorAll('.wt-pt').forEach(g => {
    const show = () => {
      const p = pts[parseInt(g.dataset.idx, 10)];
      const cals = hasDayLogs(p.date) ? calcDayNutrients(p.date).calories : 0;
      tip.innerHTML = `
        <div style="font-weight:700;">${p.short}</div>
        <div class="num" style="color:var(--txt-amber);font-weight:700;">Trend (EWMA): ${fmtVal(p.ew, 1)} lb</div>
        <div class="num" style="color:var(--txt-sky);">Scale: ${fmtVal(p.weight, 1)} lb</div>
        <div class="num" style="color:var(--text-muted);font-size:10.5px;">Intake: ${cals > 0 ? fmtVal(cals, 0) + ' kcal' : 'No logs'}</div>
      `;
      tip.style.left = `${Math.min(Math.max(8, p.x - 78), Math.max(8, W - 186))}px`;
      tip.style.top = '10px';
      tip.classList.add('visible');
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('click', show);
    g.addEventListener('mouseleave', () => tip.classList.remove('visible'));
  });
}

function renderBodyMeasurementsSummary() {
  const card = document.getElementById('measTrendsCard');
  const grid = document.getElementById('measSummaryGrid');
  const whtrPill = document.getElementById('whtrPill');
  if (!card || !grid) return;

  const allLogs = [...(store.state.weightLogs || [])].sort((a, b) => a.date.localeCompare(b.date));
  const cards = [];
  let latestWaist = null;

  for (const m of MEAS_FIELDS) {
    const series = allLogs.filter(w => Number.isFinite(w[m.key]) && w[m.key] > 0);
    if (series.length === 0) continue;
    const first = series[0][m.key];
    const last = series[series.length - 1][m.key];
    const delta = series.length >= 2 ? (last - first) : null;
    if (m.key === 'waist') latestWaist = last;
    const dStr = delta !== null
      ? `<span style="color:${m.key === 'waist' ? (delta <= 0 ? '#6ee7b7' : '#fcd34d') : (delta >= 0 ? '#6ee7b7' : '#fda4af')};">${delta >= 0 ? '+' : ''}${delta.toFixed(1)}"</span>`
      : '<span style="color:var(--text-dim);">First log</span>';
    cards.push(`
      <div class="stat-tile">
        <div class="stat-label">${m.label}</div>
        <div class="stat-val num">${fmtVal(last, 1)}"</div>
        <div class="num" style="font-size:11px;margin-top:2px;">${dStr} · ${series.length} log${series.length === 1 ? '' : 's'}</div>
      </div>
    `);
  }

  if (cards.length === 0) {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');
  grid.innerHTML = cards.join('');

  const totalIn = (Number(store.state.profile.heightFt) || 0) * 12 + (Number(store.state.profile.heightIn) || 0);
  if (latestWaist && totalIn > 0) {
    const ratio = latestWaist / totalIn;
    whtrPill.textContent = `WHtR: ${ratio.toFixed(2)} ${ratio < 0.5 ? '✓ (<0.50)' : '(target <0.50)'}`;
  } else {
    whtrPill.textContent = 'Set height + waist for WHtR';
  }
}

/* Recaps: Last Completed Week (Sun-Sat) & Last Completed Month */
function getRecapBounds(mode) {
  const today = parseDateKey(getLogicalTodayKey());
  today.setHours(12, 0, 0, 0);
  if (mode === 'month') {
    const y = today.getMonth() === 0 ? today.getFullYear() - 1 : today.getFullYear();
    const m = today.getMonth() === 0 ? 11 : today.getMonth() - 1;
    const start = new Date(y, m, 1, 12, 0, 0);
    const end = new Date(y, m + 1, 0, 12, 0, 0);
    return {
      startKey: toDateKey(start),
      endKey: toDateKey(end),
      totalDays: end.getDate(),
      title: 'Last Completed Month',
      subtitle: start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    };
  }
  // Last completed Sun-Sat week
  const dow = today.getDay(); // 0=Sun..6=Sat
  const thisSun = new Date(today);
  thisSun.setDate(today.getDate() - dow);
  const prevSun = new Date(thisSun);
  prevSun.setDate(thisSun.getDate() - 7);
  const prevSat = new Date(thisSun);
  prevSat.setDate(thisSun.getDate() - 1);
  const fmt = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return {
    startKey: toDateKey(prevSun),
    endKey: toDateKey(prevSat),
    totalDays: 7,
    title: 'Last Completed Week',
    subtitle: `${fmt(prevSun)} – ${fmt(prevSat)}, ${prevSat.getFullYear()} (Sun–Sat)`
  };
}

function renderRecapsTab() {
  document.querySelectorAll('[data-recap-mode]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.recapMode === store.recapMode);
  });
  const b = getRecapBounds(store.recapMode);
  document.getElementById('recapTitle').textContent = b.title;
  document.getElementById('recapPeriodSub').textContent = b.subtitle;

  const statsEl = document.getElementById('recapStatsGrid');
  const mvpEl = document.getElementById('recapMvpGrid');
  const emptyEl = document.getElementById('recapEmptyNote');

  let daysLogged = 0, totalCal = 0, totalPro = 0, totalCost = 0, bioSum = 0, bioGoalSum = 0;
  let bestBioDay = null;
  const loggedCals = [];
  const foodAgg = {};

  for (let i = 0; i < b.totalDays; i++) {
    const dk = shiftDateKey(b.startKey, i);
    const entries = getDayEntries(dk);
    if (!entries.length || isDayIncomplete(dk)) continue;
    daysLogged++;
    const dt = calcDayNutrients(dk);
    const dc = calcDayCost(dk);
    const bioObj = countBioGoals(dt, true, dk);
    totalCal += dt.calories || 0;
    totalPro += dt.protein || 0;
    totalCost += dc;
    bioSum += bioObj.minMet;
    bioGoalSum += bioObj.goalMet;
    loggedCals.push({ dk, cal: dt.calories || 0 });
    if (!bestBioDay || bioObj.minMet > bestBioDay.score || (bioObj.minMet === bestBioDay.score && bioObj.goalMet > (bestBioDay.goal || 0))) {
      bestBioDay = { dk, score: bioObj.minMet, goal: bioObj.goalMet };
    }

    for (const e of entries) {
      const q = normalizeQty(e.qty) || 1;
      const fn = getEntryNutrients(e);
      const fc = getEntryCost(e) * q;
      const name = e.snapshot?.name || (store.state.foods.find(f => f.id === e.foodId)?.name) || 'Logged Item';
      const icon = e.snapshot?.icon || (store.state.foods.find(f => f.id === e.foodId)?.icon) || '🍽️';
      const key = `${icon}|${name}`;
      if (!foodAgg[key]) foodAgg[key] = { name, icon, cal: 0, pro: 0, cost: 0, servings: 0 };
      foodAgg[key].cal += (fn.calories || 0) * q;
      foodAgg[key].pro += (fn.protein || 0) * q;
      foodAgg[key].cost += fc;
      foodAgg[key].servings = normalizeQty(foodAgg[key].servings + q);
    }
  }

  document.getElementById('recapDaysPill').textContent = `${daysLogged} / ${b.totalDays} days logged`;

  // Weight delta during period
  const wtInPeriod = [...(store.state.weightLogs || [])]
    .filter(w => Number.isFinite(w.weight) && w.weight > 0 && w.date >= b.startKey && w.date <= b.endKey)
    .sort((a, b2) => a.date.localeCompare(b2.date));
  let wtTrendTxt = '—';
  if (wtInPeriod.length >= 2) {
    const d = wtInPeriod[wtInPeriod.length - 1].weight - wtInPeriod[0].weight;
    wtTrendTxt = `${d >= 0 ? '+' : ''}${d.toFixed(1)} lb`;
  } else if (wtInPeriod.length === 1) {
    wtTrendTxt = `${fmtVal(wtInPeriod[0].weight, 1)} lb (1 log)`;
  }

  if (daysLogged === 0) {
    statsEl.innerHTML = '';
    mvpEl.innerHTML = '';
    emptyEl.textContent = `No food logs recorded for ${b.subtitle} yet. Once a full week or month finishes with logged days, your recap appears here automatically.`;
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  const avgCal = totalCal / daysLogged;
  const avgPro = totalPro / daysLogged;
  const avgBio = bioSum / daysLogged;
  const avgBioGoal = bioGoalSum / daysLogged;

  // First-half vs Second-half calorie trend
  let calTrendTxt = '—';
  let calTrendColor = 'var(--text-muted)';
  if (loggedCals.length >= 2) {
    const mid = Math.floor(loggedCals.length / 2);
    const h1 = loggedCals.slice(0, mid).reduce((a, x) => a + x.cal, 0) / mid;
    const h2 = loggedCals.slice(mid).reduce((a, x) => a + x.cal, 0) / (loggedCals.length - mid);
    const diff = Math.round(h2 - h1);
    if (Math.abs(diff) < 25) {
      calTrendTxt = 'Steady';
      calTrendColor = 'var(--sky)';
    } else {
      calTrendTxt = `${diff > 0 ? '↑ +' : '↓ '}${diff} kcal/d`;
      calTrendColor = diff > 0 ? '#6ee7b7' : '#fcd34d';
    }
  }

  statsEl.innerHTML = `
    <div class="stat-tile"><div class="stat-label">Total Calories</div><div class="stat-val num">${fmtVal(totalCal, 0)}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${fmtVal(avgCal, 0)} kcal / logged day</div></div>
    <div class="stat-tile"><div class="stat-label">Avg Protein</div><div class="stat-val num" style="color:var(--sky);">${fmtVal(avgPro, 0)}g/d</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${fmtVal(totalPro, 0)}g total</div></div>
    <div class="stat-tile"><div class="stat-label">Money Spent</div><div class="stat-val num" style="color:var(--emerald);">${fmtMoney(totalCost)}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${totalCal > 0 && totalCost > 0 ? fmtMoney((totalCost / totalCal) * 1000) + ' / 1k kcal' : 'Add prices to track'}</div></div>
    <div class="stat-tile"><div class="stat-label">Calorie Trend</div><div class="stat-val num" style="color:${calTrendColor};">${calTrendTxt}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">1st half vs. 2nd half</div></div>
    <div class="stat-tile"><div class="stat-label">Avg Bio Score</div><div class="stat-val num"><span style="color:var(--txt-emerald);">${avgBio.toFixed(1)}</span> <span style="color:var(--txt-amber);">(${avgBioGoal.toFixed(1)})</span> / ${SCORED_NUTRIENTS.length}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">Avg min (goal) met / day</div></div>
    <div class="stat-tile"><div class="stat-label">Weight Trend</div><div class="stat-val num" style="color:var(--txt-amber);">${wtTrendTxt}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${wtInPeriod.length} weigh-in${wtInPeriod.length === 1 ? '' : 's'}</div></div>
    ${(() => {
      let gCals = 0, gCalN = 0, gSteps = 0, gStepN = 0, gHrv = 0, gHrvN = 0, gRhr = 0, gRhrN = 0, gInt = 0;
      for (let i = 0; i < b.totalDays; i++) {
        const g = getDayGarmin(shiftDateKey(b.startKey, i));
        if (!g) continue;
        if (Number.isFinite(g.totalCals) && g.totalCals > 500) { gCals += g.totalCals; gCalN++; }
        if (Number.isFinite(g.steps)) { gSteps += g.steps; gStepN++; }
        if (Number.isFinite(g.hrvAvg) && g.hrvAvg > 0) { gHrv += g.hrvAvg; gHrvN++; }
        if (Number.isFinite(g.rhr) && g.rhr > 0) { gRhr += g.rhr; gRhrN++; }
        gInt += (Number(g.modMins) || 0) + (Number(g.vigMins) || 0) * 2;
      }
      if (!gCalN && !gStepN && !gHrvN) return '';
      return `
        <div class="stat-tile"><div class="stat-label">⌚ Watch Burn &amp; Steps</div><div class="stat-val num" style="color:var(--sky);">${gCalN ? fmtVal(gCals / gCalN, 0) + ' kcal/d' : '—'}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${gStepN ? fmtVal(gSteps / gStepN, 0) + ' steps/d' : '—'} · ${gInt}m intensity</div></div>
        <div class="stat-tile"><div class="stat-label">⌚ Avg HRV &amp; RHR</div><div class="stat-val num" style="color:var(--txt-emerald);">${gHrvN ? Math.round(gHrv / gHrvN) + ' ms' : '—'}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">RHR: ${gRhrN ? Math.round(gRhr / gRhrN) + ' bpm' : '—'}</div></div>
      `;
    })()}
  `;

  const items = Object.values(foodAgg);
  const topCal = [...items].sort((a, b2) => b2.cal - a.cal)[0];
  const topPro = [...items].sort((a, b2) => b2.pro - a.pro)[0];
  const topFreq = [...items].sort((a, b2) => b2.servings - a.servings)[0];
  const topCost = [...items].filter(x => x.cost > 0).sort((a, b2) => b2.cost - a.cost)[0];
  const bestValPro = [...items]
    .filter(x => x.cost > 0 && x.pro >= 10)
    .sort((a, b2) => (a.cost / a.pro) - (b2.cost / b2.pro))[0];

  const mvps = [];
  if (topCal) {
    const pct = totalCal > 0 ? Math.round((topCal.cal / totalCal) * 100) : 0;
    mvps.push(`<div class="recap-mvp-tile"><div class="recap-mvp-kicker">🔥 Most Calories From</div><div class="recap-mvp-main"><span>${renderIcon(topCal.icon, 18)}</span><span>${esc(topCal.name)}</span></div><div class="recap-mvp-sub num">${fmtVal(topCal.cal, 0)} kcal (${pct}% of total)</div></div>`);
  }
  if (topPro) {
    const pct = totalPro > 0 ? Math.round((topPro.pro / totalPro) * 100) : 0;
    mvps.push(`<div class="recap-mvp-tile"><div class="recap-mvp-kicker">💪 Most Protein From</div><div class="recap-mvp-main"><span>${renderIcon(topPro.icon, 18)}</span><span>${esc(topPro.name)}</span></div><div class="recap-mvp-sub num">${fmtVal(topPro.pro, 0)}g protein (${pct}% of total)</div></div>`);
  }
  if (topFreq) {
    mvps.push(`<div class="recap-mvp-tile"><div class="recap-mvp-kicker">🏆 Most Eaten Food</div><div class="recap-mvp-main"><span>${renderIcon(topFreq.icon, 18)}</span><span>${esc(topFreq.name)}</span></div><div class="recap-mvp-sub num">${fmtVal(topFreq.servings, 1)} servings logged</div></div>`);
  }
  if (topCost) {
    const pct = totalCost > 0 ? Math.round((topCost.cost / totalCost) * 100) : 0;
    mvps.push(`<div class="recap-mvp-tile"><div class="recap-mvp-kicker">💰 Top Spend Driver</div><div class="recap-mvp-main"><span>${renderIcon(topCost.icon, 18)}</span><span>${esc(topCost.name)}</span></div><div class="recap-mvp-sub num">${fmtMoney(topCost.cost)} (${pct}% of spend)</div></div>`);
  }
  if (bestValPro) {
    const per50 = (bestValPro.cost / bestValPro.pro) * 50;
    mvps.push(`<div class="recap-mvp-tile"><div class="recap-mvp-kicker">⚡ Best Value Protein</div><div class="recap-mvp-main"><span>${renderIcon(bestValPro.icon, 18)}</span><span>${esc(bestValPro.name)}</span></div><div class="recap-mvp-sub num">${fmtMoney(per50)} / 50g protein</div></div>`);
  }
  if (bestBioDay) {
    const dStr = parseDateKey(bestBioDay.dk).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    mvps.push(`<div class="recap-mvp-tile"><div class="recap-mvp-kicker">🎯 Best Bio Score Day</div><div class="recap-mvp-main"><span>✨</span><span>${dStr}</span></div><div class="recap-mvp-sub num">${bestBioDay.score} / ${SCORED_NUTRIENTS.length} FDA goals hit</div></div>`);
  }
  mvpEl.innerHTML = mvps.join('');
}


/* ==================== HEATMAP (7 DAYS ACROSS, VERTICAL WEEKDAYS) ==================== */
export function classifyHeatmapCell(metric, val, ctx = {}) {
  const totalNu = Math.max(1, Number(ctx.totalNu) || SCORED_NUTRIENTS.length || 15);
  if (metric === 'bio') {
    if (val >= totalNu - 1) return 'lvl-gold';
    if (val >= Math.round(totalNu * 0.80)) return 'lvl-4';
    if (val >= Math.round(totalNu * 0.66)) return 'lvl-3';
    if (val >= Math.round(totalNu * 0.46)) return 'lvl-2';
    return 'lvl-1';
  }
  if (metric === 'bio-goals') {
    const gPct = val / totalNu;
    return gPct >= 0.8 ? 'lvl-gold' : gPct >= 0.55 ? 'goal-4' : gPct >= 0.35 ? 'goal-3' : gPct >= 0.15 ? 'goal-2' : 'goal-1';
  }
  if (metric === 'bio-overs') {
    return val === 0 ? 'lvl-3' : val === 1 ? 'warn-hi' : val === 2 ? 'over-hi' : 'over-max';
  }
  if (metric === 'calories') {
    const target = Number(ctx.calTarget) > 0 ? Number(ctx.calTarget) : 2000;
    const pct = val / target;
    if (pct > 1.15) return 'over-max';
    if (pct > 1.07) return 'warn-hi';
    if (pct >= 0.95) return 'lvl-gold';
    if (pct >= 0.86) return 'lvl-4';
    if (pct >= 0.76) return 'lvl-3';
    if (pct >= 0.65) return 'lvl-2';
    return 'lvl-1';
  }
  if (metric === 'protein') {
    const pGoal = Number(ctx.proGoal) > 0 ? Number(ctx.proGoal) : 120;
    const pPct = val / pGoal;
    if (pPct >= 1.0) return 'lvl-gold';
    if (pPct >= 0.88) return 'lvl-4';
    if (pPct >= 0.75) return 'lvl-3';
    if (pPct >= 0.62) return 'lvl-2';
    return 'lvl-1';
  }
  // spend: <=10 gold, 10.01–18 green scale, 18.01–25 amber to red, >25 solid red
  if (val <= 10) return 'lvl-gold';
  if (val <= 12.5) return 'lvl-4';
  if (val <= 15.5) return 'lvl-3';
  if (val <= 18) return 'lvl-2';
  if (val <= 21.5) return 'warn-hi';
  if (val <= 25) return 'over-hi';
  return 'over-max';
}

function renderHeatmapTab() {
  document.querySelectorAll('[data-hm-metric]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.hmMetric === hmMetric);
  });

  const todayKey = getLogicalTodayKey();
  const todayObj = parseDateKey(todayKey);
  const dowToday = todayObj.getDay(); // 0=Sun..6=Sat
  const endSat = shiftDateKey(todayKey, 6 - dowToday);
  const weeks = 12;
  const startSun = shiftDateKey(endSat, -(weeks * 7 - 1));

  const calTarget = Number(getEffectiveTarget('calories', todayKey)?.target) || 2000;
  const proTarget = Number(getEffectiveTarget('protein').target) || 120;

  const dayData = {};
  const dowBuckets = Array.from({ length: 7 }, () => ({ count: 0, sum: 0 }));
  let loggedCount = 0;
  let bioSum = 0;
  let bioGoalSum = 0;
  let bioOverSum = 0;

  for (let i = 0; i < weeks * 7; i++) {
    const dk = shiftDateKey(startSun, i);
    const future = dk > todayKey;
    const hasLog = !future && hasDayLogs(dk);
    const incomplete = hasLog && isDayIncomplete(dk);
    let bio = 0, bioGoal = 0, bioOver = 0, cal = 0, pro = 0, cost = 0, val = 0, cls = 'lvl-0', txt = '';
    if (hasLog) {
      const dt = calcDayNutrients(dk);
      cal = dt.calories || 0;
      pro = dt.protein || 0;
      cost = calcDayCost(dk);
      const bioObj = countBioGoals(dt, true, dk);
      bio = bioObj.minMet;
      bioGoal = bioObj.goalMet;
      bioOver = bioObj.overCount || 0;

      const totalNu = Math.max(1, SCORED_NUTRIENTS.length);
      const dayCalTarget = Number(getEffectiveTarget('calories', dk)?.target) || calTarget;
      const proGoal = Number(getEffectiveTarget('protein', dk)?.target) || proTarget || 120;
      if (hmMetric === 'bio') {
        val = bio;
        cls = classifyHeatmapCell('bio', bio, { totalNu });
        txt = String(bio);
      } else if (hmMetric === 'bio-goals') {
        val = bioGoal;
        cls = classifyHeatmapCell('bio-goals', bioGoal, { totalNu });
        txt = String(bioGoal);
      } else if (hmMetric === 'bio-overs') {
        val = bioOver;
        cls = classifyHeatmapCell('bio-overs', bioOver);
        txt = String(bioOver);
      } else if (hmMetric === 'calories') {
        val = cal;
        const pct = dayCalTarget > 0 ? cal / dayCalTarget : 0;
        cls = classifyHeatmapCell('calories', cal, { calTarget: dayCalTarget });
        txt = Math.round(pct * 100) + '%';
      } else if (hmMetric === 'protein') {
        val = pro;
        cls = classifyHeatmapCell('protein', pro, { proGoal });
        txt = Math.round(pro) + 'g';
      } else {
        val = cost;
        cls = classifyHeatmapCell('spend', cost);
        txt = cost > 0 ? '$' + Math.round(cost) : '$0';
      }
      if (!incomplete) {
        loggedCount++;
        bioSum += bio;
        bioGoalSum += bioGoal;
        bioOverSum += bioOver;
        const dow = i % 7;
        dowBuckets[dow].count++;
        dowBuckets[dow].sum += val;
      }
    }
    dayData[dk] = { dk, future, hasLog, incomplete, bio, bioGoal, bioOver, cal, pro, cost, val, cls, txt };
  }

  // Render 12 rows (Sun -> Sat columns)
  const rowsHtml = [];
  for (let w = 0; w < weeks; w++) {
    const wkStart = shiftDateKey(startSun, w * 7);
    const wkLbl = parseDateKey(wkStart).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    let cells = `<div class="hm-wk-lbl num">${wkLbl}</div>`;
    for (let d = 0; d < 7; d++) {
      const dk = shiftDateKey(wkStart, d);
      const c = dayData[dk];
      const extra = (c.future ? ' future' : '') + (c.incomplete ? ' incomplete-day' : '') + (dk === todayKey ? ' today-ring' : '') + (dk === hmSelectedDate ? ' selected' : '');
      cells += `<button type="button" class="hm-cell ${c.cls}${extra} num" data-hm-day="${dk}" title="${dk}">${c.hasLog ? c.txt : ''}</button>`;
    }
    rowsHtml.push(`<div class="hm-week-row">${cells}</div>`);
  }
  document.getElementById('hmGridRows').innerHTML = rowsHtml.join('');

  // Legend
  const legendEl = document.getElementById('hmLegend');
  if (hmMetric === 'spend') {
    legendEl.innerHTML = '<span>≤$10</span><span class="hm-leg-sq lvl-gold"></span><span class="hm-leg-sq lvl-4"></span><span class="hm-leg-sq lvl-3"></span><span class="hm-leg-sq lvl-2"></span><span>$18</span><span class="hm-leg-sq warn-hi"></span><span class="hm-leg-sq over-hi"></span><span class="hm-leg-sq over-max"></span><span>$25+</span>';
  } else if (hmMetric === 'calories') {
    legendEl.innerHTML = '<span>&lt;65%</span><span class="hm-leg-sq lvl-1"></span><span class="hm-leg-sq lvl-2"></span><span class="hm-leg-sq lvl-3"></span><span class="hm-leg-sq lvl-4"></span><span class="hm-leg-sq lvl-gold"></span><span>95–107%</span><span class="hm-leg-sq warn-hi"></span><span class="hm-leg-sq over-max"></span><span>115%+</span>';
  } else if (hmMetric === 'protein') {
    legendEl.innerHTML = '<span>&lt;62%</span><span class="hm-leg-sq lvl-1"></span><span class="hm-leg-sq lvl-2"></span><span class="hm-leg-sq lvl-3"></span><span class="hm-leg-sq lvl-4"></span><span class="hm-leg-sq lvl-gold"></span><span>100%+</span>';
  } else if (hmMetric === 'bio-goals') {
    legendEl.innerHTML = '<span>No log</span><span class="hm-leg-sq lvl-0"></span><span class="hm-leg-sq goal-1"></span><span class="hm-leg-sq goal-2"></span><span class="hm-leg-sq goal-3"></span><span class="hm-leg-sq goal-4"></span><span class="hm-leg-sq lvl-gold"></span><span>12–15 ★</span>';
  } else if (hmMetric === 'bio-overs') {
    legendEl.innerHTML = '<span>No log</span><span class="hm-leg-sq lvl-0"></span><span class="hm-leg-sq lvl-3"></span><span>0</span><span class="hm-leg-sq warn-hi"></span><span>1</span><span class="hm-leg-sq over-hi"></span><span>2</span><span class="hm-leg-sq over-max"></span><span>3+ over</span>';
  } else {
    legendEl.innerHTML = '<span>&lt;7</span><span class="hm-leg-sq lvl-1"></span><span class="hm-leg-sq lvl-2"></span><span class="hm-leg-sq lvl-3"></span><span class="hm-leg-sq lvl-4"></span><span class="hm-leg-sq lvl-gold"></span><span>14–15</span>';
  }

  // Click handler for inspecting any day square
  const detailBar = document.getElementById('hmDetailBar');
  const showDetail = dk => {
    const c = dayData[dk];
    if (!c || c.future) { detailBar.classList.add('hidden'); return; }
    hmSelectedDate = dk;
    document.querySelectorAll('.hm-cell').forEach(el => el.classList.toggle('selected', el.dataset.hmDay === dk));
    const dStr = parseDateKey(dk).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    if (!c.hasLog) {
      detailBar.innerHTML = `<strong>${dStr}</strong><span style="color:var(--text-dim);">No food entries logged</span>`;
    } else {
      detailBar.innerHTML = `
        <strong>${dStr}</strong>
        ${c.incomplete ? '<span class="hm-inc-tag">Incomplete · excluded</span>' : ''}
        <span class="num"><span style="color:var(--txt-emerald);">Bio: ${c.bio}</span> <span style="color:var(--txt-gold);">(${c.bioGoal})</span>/${SCORED_NUTRIENTS.length}${c.bioOver > 0 ? ` <span style="color:var(--txt-rose);">· ${c.bioOver} over</span>` : ''}</span>
        <span class="num">Cal: ${fmtVal(c.cal, 0)} kcal</span>
        <span class="num" style="color:var(--txt-sky);">Pro: ${fmtVal(c.pro, 0)}g</span>
        <span class="num" style="color:var(--txt-amber);">Spend: ${fmtMoney(c.cost)}</span>
      `;
    }
    detailBar.classList.remove('hidden');
  };
  document.querySelectorAll('[data-hm-day]').forEach(btn => {
    btn.addEventListener('click', () => showDetail(btn.dataset.hmDay));
  });
  if (hmSelectedDate && dayData[hmSelectedDate]) showDetail(hmSelectedDate);

  // Day-of-week averages (Sun..Sat)
  const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const avgs = dowBuckets.map((b, i) => ({ name: DOW_NAMES[i], count: b.count, avg: b.count > 0 ? b.sum / b.count : 0 }));
  const maxAvg = Math.max(1, ...avgs.map(a => a.avg));
  const withLogs = avgs.filter(a => a.count > 0);
  const lowerBetter = hmMetric === 'spend' || hmMetric === 'bio-overs';
  const bestDow = withLogs.length ? [...withLogs].sort((a, b) => lowerBetter ? a.avg - b.avg : b.avg - a.avg)[0] : null;
  const worstDow = withLogs.length >= 2 ? [...withLogs].sort((a, b) => lowerBetter ? b.avg - a.avg : a.avg - b.avg)[0] : null;

  const fmtDow = v => {
    if (hmMetric === 'bio' || hmMetric === 'bio-goals' || hmMetric === 'bio-overs') return v.toFixed(1);
    if (hmMetric === 'calories') return fmtVal(v, 0);
    if (hmMetric === 'protein') return `${fmtVal(v, 0)}g`;
    return fmtMoney(v);
  };

  const avgOverTxt = loggedCount && bioOverSum > 0 ? ` <span style="color:var(--txt-rose);font-size:12px;">· ${(bioOverSum / loggedCount).toFixed(1)} over</span>` : '';
  document.getElementById('hmStatsGrid').innerHTML = `
    <div class="stat-tile"><div class="stat-label">Logged (12 Wks)</div><div class="stat-val num">${loggedCount} / 84d</div></div>
    <div class="stat-tile"><div class="stat-label">Avg Bio Score</div><div class="stat-val num">${loggedCount ? `<span style="color:var(--txt-emerald);">${(bioSum / loggedCount).toFixed(1)}</span> <span style="color:var(--txt-gold);">(${(bioGoalSum / loggedCount).toFixed(1)})</span>` : '—'} / ${SCORED_NUTRIENTS.length}${avgOverTxt}</div></div>
    <div class="stat-tile"><div class="stat-label">Strongest Day</div><div class="stat-val num" style="color:var(--sky);">${bestDow ? `${bestDow.name} (${fmtDow(bestDow.avg)})` : '—'}</div></div>
    <div class="stat-tile"><div class="stat-label">Weakest Day</div><div class="stat-val num" style="color:var(--txt-amber);">${worstDow ? `${worstDow.name} (${fmtDow(worstDow.avg)})` : '—'}</div></div>
  `;

  document.getElementById('hmDowBars').innerHTML = avgs.map(a => {
    const hPct = a.count > 0 ? Math.max(8, Math.round((a.avg / maxAvg) * 100)) : 0;
    const barBg = hmMetric === 'spend'
      ? 'linear-gradient(180deg, #fbbf24, #d97706)'
      : hmMetric === 'bio-goals'
        ? 'linear-gradient(180deg, #fde047, #eab308)'
        : hmMetric === 'bio-overs'
          ? 'linear-gradient(180deg, #f43f5e, #be123c)'
          : 'linear-gradient(180deg, #34d399, #059669)';
    return `
      <div class="dow-col">
        <div class="dow-bar-val num">${a.count > 0 ? fmtDow(a.avg) : '—'}</div>
        <div class="dow-bar-track"><div class="dow-bar-fill" style="height:${hPct}%;background:${barBg};"></div></div>
        <div class="dow-bar-lbl">${a.name}</div>
      </div>
    `;
  }).join('');
}

/* ==================== MEAL TIMING (14-DAY RUNNING AVERAGE) ==================== */
function fmtMinsTo12(mins) {
  if (!Number.isFinite(mins)) return '—';
  const clamped = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
function fmtHourShort(hr24) {
  const h = ((hr24 % 24) + 24) % 24;
  return h === 0 ? '12a' : h === 12 ? '12p' : h > 12 ? `${h - 12}p` : `${h}a`;
}

function renderTimingTab() {
  document.querySelectorAll('[data-timing-metric]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.timingMetric === timingMetric);
  });

  const cutoffH = getDayCutoffHour();
  const cutoffM = cutoffH * 60;
  const dayEndM = cutoffM + 1440;
  const tickHours = [0, 4, 8, 12, 16, 20, 24].map(off => cutoffH + off);

  const days = [];
  const buckets = Array.from({ length: 12 }, (_, idx) => ({
    hourStart: (cutoffH + idx * 2) % 24,
    calSum: 0,
    proSum: 0
  }));
  const lateCutoffM = getLateMealCutoffMins();
  const lateCutoffLbl = fmtLateCutoffLabel(lateCutoffM);
  let firstSum = 0, lastSum = 0, windowSum = 0, loggedDays = 0;
  let morningCal = 0, afternoonCal = 0, eveningCal = 0, lateCal = 0, totalCalAll = 0;
  let morningPro = 0, afternoonPro = 0, eveningPro = 0, latePro = 0, totalProAll = 0;
  let totalPulses25g = 0, totalSittingsPro = 0, totalSittingCount = 0;

  for (let i = 13; i >= 0; i--) {
    const dk = shiftDateKey(store.currentDate, -i);
    const entries = isDayIncomplete(dk) ? [] : getDayEntries(dk);
    const short = parseDateKey(dk).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const timed = [];
    for (const e of entries) {
      const mins = parseLogicalMins(e.timestamp);
      if (mins === null) continue;
      const q = normalizeQty(e.qty) || 1;
      const fn = getEntryNutrients(e);
      const cal = (fn.calories || 0) * q;
      const pro = (fn.protein || 0) * q;
      const name = e.snapshot?.name || (store.state.foods.find(f => f.id === e.foodId)?.name) || 'Meal';
      timed.push({ mins, cal, pro, name, ts: e.timestamp });
    }
    timed.sort((a, b) => a.mins - b.mins);

    if (timed.length > 0) {
      loggedDays++;
      const firstM = timed[0].mins;
      const lastM = timed[timed.length - 1].mins;
      firstSum += firstM;
      lastSum += lastM;
      windowSum += Math.max(0, lastM - firstM);

      // Group entries within 60 mins into meal "pulses" to count 25g+ protein pulses
      const pulses = [];
      for (const item of timed) {
        const bIdx = Math.min(11, Math.max(0, Math.floor((item.mins - cutoffM) / 120)));
        buckets[bIdx].calSum += item.cal;
        buckets[bIdx].proSum += item.pro;
        totalCalAll += item.cal;
        totalProAll += item.pro;
        if (item.mins < 720) { morningCal += item.cal; morningPro += item.pro; }
        else if (item.mins < 1200) { afternoonCal += item.cal; afternoonPro += item.pro; }
        else { eveningCal += item.cal; eveningPro += item.pro; }
        if (item.mins >= lateCutoffM) { lateCal += item.cal; latePro += item.pro; }

        if (!pulses.length || item.mins - pulses[pulses.length - 1].end > 60) {
          pulses.push({ start: item.mins, end: item.mins, pro: item.pro });
        } else {
          pulses[pulses.length - 1].end = item.mins;
          pulses[pulses.length - 1].pro += item.pro;
        }
      }
      totalPulses25g += pulses.filter(p => p.pro >= 25).length;
      for (const p of pulses) {
        if (p.pro >= 5) {
          totalSittingsPro += p.pro;
          totalSittingCount++;
        }
      }
      days.push({ dk, short, timed, firstM, lastM });
    } else {
      days.push({ dk, short, timed: [], firstM: null, lastM: null });
    }
  }

  document.getElementById('timingDaysPill').textContent = `${loggedDays} / 14 days`;
  const emptyEl = document.getElementById('timingEmptyNote');
  const winSvg = document.getElementById('timingWindowSvg');
  const curveSvg = document.getElementById('timingCurveSvg');
  const statsEl = document.getElementById('timingStatsGrid');
  const insightsEl = document.getElementById('timingInsights');

  if (loggedDays === 0) {
    statsEl.innerHTML = `
      <div class="stat-tile"><div class="stat-label">Avg First Bite</div><div class="stat-val num" style="color:var(--sky);">—</div><div style="font-size:10.5px;color:var(--text-dim);">14-day running avg</div></div>
      <div class="stat-tile"><div class="stat-label">Avg Last Bite</div><div class="stat-val num" style="color:var(--txt-amber);">—</div><div style="font-size:10.5px;color:var(--text-dim);">14-day running avg</div></div>
      <div class="stat-tile"><div class="stat-label">Avg Eating Window</div><div class="stat-val num" style="color:var(--emerald);">—</div><div style="font-size:10.5px;color:var(--text-dim);">Overnight fast</div></div>
      <div class="stat-tile"><div class="stat-label">After 8 PM Share</div><div class="stat-val num">—</div><div style="font-size:10.5px;color:var(--text-dim);">of daily ${timingMetric === 'protein' ? 'protein' : 'calories'}</div></div>
    `;
    const winShell0 = document.getElementById('timingWindowShell');
    const { W: W1, H: H1 } = syncSvgDimensions(winSvg, winShell0, 800, 250);
    const padL0 = 54, padR0 = 16, padT0 = 16, padB0 = 26;
    const innerW0 = Math.max(120, W1 - padL0 - padR0);
    const xAtM0 = m => padL0 + ((m - cutoffM) / 1440) * innerW0;
    let g0 = '';
    tickHours.forEach(hr => {
      const m = hr * 60;
      const x = xAtM0(m);
      const lbl = fmtHourShort(hr);
      g0 += `<line x1="${x.toFixed(1)}" y1="${padT0}" x2="${x.toFixed(1)}" y2="${H1 - padB0}" stroke="var(--chart-grid)" stroke-width="1"/><text x="${x.toFixed(1)}" y="${H1 - 8}" text-anchor="middle" fill="var(--chart-axis)" font-size="10">${lbl}</text>`;
    });
    winSvg.innerHTML = g0;

    const curveShell0 = document.getElementById('timingCurveShell');
    const { W: W2, H: H2 } = syncSvgDimensions(curveSvg, curveShell0, 800, 200);
    const pL0 = 44, pR0 = 14, pT0 = 16, pB0 = 26, cW0 = Math.max(120, W2 - pL0 - pR0), cH0 = Math.max(80, H2 - pT0 - pB0);
    let g2 = '';
    for (let s = 0; s <= 3; s++) {
      const y = pT0 + cH0 - (s / 3) * cH0;
      g2 += `<line x1="${pL0}" y1="${y.toFixed(1)}" x2="${W2 - pR0}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/>`;
    }
    for (let i = 0; i < 12; i++) {
      const hr = (cutoffH + i * 2) % 24, cx = pL0 + (i + 0.5) * (cW0 / 12);
      const lbl = fmtHourShort(hr);
      g2 += `<text x="${cx.toFixed(1)}" y="${H2 - 8}" text-anchor="middle" fill="var(--chart-axis)" font-size="9.5">${lbl}</text>`;
    }
    curveSvg.innerHTML = g2;
    insightsEl.innerHTML = '';
    emptyEl.textContent = 'No timestamped food entries in the past 14 days yet. Log foods to populate your eating window, 24-hour curve, and protein spacing.';
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  const isPro = timingMetric === 'protein';
  const avgFirst = firstSum / loggedDays;
  const avgLast = lastSum / loggedDays;
  const avgWinHrs = (windowSum / loggedDays) / 60;
  const overnightFastHrs = Math.max(0, 24 - avgWinHrs);
  const eveCalPct = totalCalAll > 0 ? Math.round((eveningCal / totalCalAll) * 100) : 0;
  const eveProPct = totalProAll > 0 ? Math.round((eveningPro / totalProAll) * 100) : 0;
  const eveSharePct = isPro ? eveProPct : eveCalPct;
  const avgPulses = totalPulses25g / loggedDays;
  const avgProPerSitting = totalSittingCount > 0 ? (totalSittingsPro / totalSittingCount) : 0;

  statsEl.innerHTML = `
    <div class="stat-tile"><div class="stat-label">Avg First Bite</div><div class="stat-val num" style="color:var(--sky);">${fmtMinsTo12(avgFirst)}</div><div style="font-size:10.5px;color:var(--text-dim);">14-day running avg</div></div>
    <div class="stat-tile"><div class="stat-label">Avg Last Bite</div><div class="stat-val num" style="color:var(--txt-amber);">${fmtMinsTo12(avgLast)}</div><div style="font-size:10.5px;color:var(--text-dim);">14-day running avg</div></div>
    <div class="stat-tile"><div class="stat-label">Avg Eating Window</div><div class="stat-val num" style="color:var(--emerald);">${avgWinHrs.toFixed(1)} hrs</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">~${overnightFastHrs.toFixed(1)}h overnight fast</div></div>
    <div class="stat-tile"><div class="stat-label">After 8 PM Share</div><div class="stat-val num" style="color:${eveSharePct > 55 ? '#fcd34d' : 'var(--text)'};">${eveSharePct}%</div><div style="font-size:10.5px;color:var(--text-dim);">of daily ${isPro ? 'protein' : 'calories'}</div></div>
  `;

  // Chart 1: 14-Day Eating Window Timeline (logical day: cutoffH -> cutoffH + 24h, e.g. 4a -> 4a)
  const winShell = document.getElementById('timingWindowShell');
  const { W: W1, H: H1 } = syncSvgDimensions(winSvg, winShell, 800, 250);
  const padL = 54, padR = 16, padT = 16, padB = 26;
  const innerW = Math.max(120, W1 - padL - padR);
  const innerH = Math.max(100, H1 - padT - padB);
  const minM = cutoffM, maxM = dayEndM;
  const xAtM = m => padL + (Math.min(maxM, Math.max(minM, m)) - minM) / (maxM - minM) * innerW;
  const rowH = innerH / 14;

  let grid1 = '';
  tickHours.forEach(hr => {
    const m = hr * 60;
    const x = xAtM(m);
    const lbl = fmtHourShort(hr);
    const isMidnight = m === 1440 && cutoffH > 0;
    grid1 += `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${H1 - padB}" stroke="${isMidnight ? '#334155' : '#1e293b'}" stroke-width="1"${isMidnight ? ' stroke-dasharray="3 3"' : ''}/>
      <text x="${x.toFixed(1)}" y="${H1 - 8}" text-anchor="middle" fill="var(--chart-axis)" font-size="10">${lbl}</text>`;
  });

  const avgFirstX = xAtM(avgFirst);
  const avgLastX = xAtM(avgLast);
  const avgLines = `
    <line x1="${avgFirstX.toFixed(1)}" y1="${padT}" x2="${avgFirstX.toFixed(1)}" y2="${H1 - padB}" stroke="#38bdf8" stroke-width="1.6" stroke-dasharray="4 3"/>
    <line x1="${avgLastX.toFixed(1)}" y1="${padT}" x2="${avgLastX.toFixed(1)}" y2="${H1 - padB}" stroke="#fbbf24" stroke-width="1.6" stroke-dasharray="4 3"/>
  `;

  const rowsSvg = days.map((d, idx) => {
    const cy = padT + idx * rowH + rowH / 2;
    const showLbl = idx % 2 === 0 || idx === 13;
    const lbl = showLbl ? `<text x="${padL - 8}" y="${(cy + 3.5).toFixed(1)}" text-anchor="end" fill="var(--chart-axis)" font-size="9.5">${d.short}</text>` : '';
    if (!d.timed.length) return lbl;
    const x1 = xAtM(d.firstM);
    const x2 = Math.max(x1 + 3, xAtM(d.lastM));
    const dots = d.timed.map(item => {
      const r = Math.min(5.5, Math.max(2.4, Math.sqrt(Math.max(10, item.cal) / 55)));
      return `<circle cx="${xAtM(item.mins).toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="#34d399" stroke="var(--bg-card)" stroke-width="1"/>`;
    }).join('');
    return `
      <g class="tm-row" data-tm-idx="${idx}" style="cursor:pointer;">
        ${lbl}
        <rect x="${padL}" y="${(cy - rowH / 2).toFixed(1)}" width="${innerW}" height="${rowH.toFixed(1)}" fill="transparent"/>
        <line x1="${x1.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="rgba(16,185,129,0.55)" stroke-width="4" stroke-linecap="round"/>
        ${dots}
      </g>
    `;
  }).join('');

  winSvg.innerHTML = grid1 + avgLines + rowsSvg;
  const winTip = document.getElementById('timingWindowTooltip');
  winSvg.querySelectorAll('.tm-row').forEach(g => {
    const show = () => {
      const d = days[parseInt(g.dataset.tmIdx, 10)];
      const hrs = ((d.lastM - d.firstM) / 60).toFixed(1);
      winTip.innerHTML = `
        <div style="font-weight:700;">${d.short} (${d.timed.length} entries)</div>
        <div class="num" style="color:var(--txt-sky);">First: ${fmtMinsTo12(d.firstM)}</div>
        <div class="num" style="color:var(--txt-amber);">Last: ${fmtMinsTo12(d.lastM)}</div>
        <div class="num" style="color:var(--txt-emerald);">Window: ${hrs} hrs</div>
      `;
      winTip.style.left = `${Math.min(Math.max(8, xAtM((d.firstM + d.lastM) / 2) - 70), Math.max(8, W1 - 170))}px`;
      winTip.style.top = '8px';
      winTip.classList.add('visible');
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('click', show);
    g.addEventListener('mouseleave', () => winTip.classList.remove('visible'));
  });

  // Chart 2: 14-Day Avg Intake by 2-Hour Block
  document.getElementById('timingCurveTitle').textContent = `14-Day Avg ${isPro ? 'Protein (g)' : 'Calories (kcal)'} by Time of Day`;
  const curveShell = document.getElementById('timingCurveShell');
  const { W: W2, H: H2 } = syncSvgDimensions(curveSvg, curveShell, 800, 200);
  const pL = 44, pR = 14, pT = 16, pB = 26;
  const cW = Math.max(120, W2 - pL - pR);
  const cH = Math.max(80, H2 - pT - pB);

  const bAvgs = buckets.map(b => ({
    hr: b.hourStart,
    val: (isPro ? b.proSum : b.calSum) / loggedDays
  }));
  const maxB = Math.max(10, ...bAvgs.map(b => b.val));
  const colW = cW / 12;

  let grid2 = '';
  for (let s = 0; s <= 3; s++) {
    const v = (maxB / 3) * s;
    const y = pT + cH - (v / maxB) * cH;
    grid2 += `<line x1="${pL}" y1="${y.toFixed(1)}" x2="${W2 - pR}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/>
      <text x="${pL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--chart-axis)" font-size="10">${Math.round(v)}</text>`;
  }

  const bars2 = bAvgs.map((b, i) => {
    const x = pL + i * colW + 3;
    const bw = Math.max(8, colW - 6);
    const bh = (b.val / maxB) * cH;
    const y = pT + cH - bh;
    const lbl = b.hr === 0 ? '12a' : b.hr === 12 ? '12p' : b.hr > 12 ? `${b.hr - 12}p` : `${b.hr}a`;
    const fill = isPro ? '#38bdf8' : '#10b981';
    return `
      <g class="tm-bar" data-b-idx="${i}" style="cursor:pointer;">
        <rect x="${x.toFixed(1)}" y="${pT}" width="${bw.toFixed(1)}" height="${cH}" fill="transparent"/>
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1.5, bh).toFixed(1)}" rx="4" fill="${fill}" fill-opacity="${b.val > 0 ? '0.82' : '0.12'}"/>
        <text x="${(x + bw / 2).toFixed(1)}" y="${H2 - 8}" text-anchor="middle" fill="var(--chart-axis)" font-size="9.5">${lbl}</text>
      </g>
    `;
  }).join('');

  curveSvg.innerHTML = grid2 + bars2;
  const cTip = document.getElementById('timingCurveTooltip');
  curveSvg.querySelectorAll('.tm-bar').forEach(g => {
    const show = () => {
      const b = bAvgs[parseInt(g.dataset.bIdx, 10)];
      const h1 = fmtMinsTo12(b.hr * 60).replace(':00 ', '');
      const h2 = fmtMinsTo12(((b.hr + 2) % 24) * 60).replace(':00 ', '');
      cTip.innerHTML = `<div style="font-weight:700;">${h1} – ${h2}</div><div class="num" style="color:${isPro ? '#7dd3fc' : '#6ee7b7'};font-weight:700;">Avg ${fmtVal(b.val, isPro ? 1 : 0)} ${isPro ? 'g protein' : 'kcal'}</div>`;
      const cx = pL + (parseInt(g.dataset.bIdx, 10) + 0.5) * colW;
      cTip.style.left = `${Math.min(Math.max(8, cx - 64), Math.max(8, W2 - 150))}px`;
      cTip.style.top = '8px';
      cTip.classList.add('visible');
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('click', show);
    g.addEventListener('mouseleave', () => cTip.classList.remove('visible'));
  });

  // Practical Insights dynamically reacting to real 14-day trends & active metric
  const mPct = isPro
    ? (totalProAll > 0 ? Math.round((morningPro / totalProAll) * 100) : 0)
    : (totalCalAll > 0 ? Math.round((morningCal / totalCalAll) * 100) : 0);
  const aPct = isPro
    ? (totalProAll > 0 ? Math.round((afternoonPro / totalProAll) * 100) : 0)
    : (totalCalAll > 0 ? Math.round((afternoonCal / totalCalAll) * 100) : 0);
  const latePct = isPro
    ? (totalProAll > 0 ? Math.round((latePro / totalProAll) * 100) : 0)
    : (totalCalAll > 0 ? Math.round((lateCal / totalCalAll) * 100) : 0);

  const peakBucket = bAvgs.reduce((best, b) => (b.val > best.val ? b : best), bAvgs[0]);
  const peakStart = fmtMinsTo12(peakBucket.hr * 60).replace(':00 ', '');
  const peakEnd = fmtMinsTo12(((peakBucket.hr + 2) % 24) * 60).replace(':00 ', '');

  const pacingTitle = isPro ? 'Protein Pacing &amp; MPS' : 'Calorie Peak &amp; Pacing';
  const pacingNote = isPro
    ? (avgPulses >= 3
        ? `Averaging <strong>${avgPulses.toFixed(1)} MPS triggers/day</strong> (≥25g pulses, ~<strong>${Math.round(avgProPerSitting)}g</strong> per sitting) — strong muscle protein synthesis spacing.`
        : avgPulses >= 2
          ? `Averaging <strong>${avgPulses.toFixed(1)} MPS triggers/day</strong> (~<strong>${Math.round(avgProPerSitting)}g</strong> per sitting). Adding one earlier 25–30g hit rounds out 3+ daily synthesis pulses.`
          : `Averaging <strong>${avgPulses.toFixed(1)} MPS triggers/day</strong> (~<strong>${Math.round(avgProPerSitting)}g</strong> per sitting) — protein is concentrated into fewer sittings; spreading 25–35g earlier improves utilization.`)
    : `Peak intake hits between <strong>${peakStart}–${peakEnd}</strong> (~<strong>${Math.round(peakBucket.val)} kcal</strong> avg) across a <strong>${avgWinHrs.toFixed(1)}h</strong> window (~${overnightFastHrs.toFixed(1)}h fast).`;

  const spreadTag = eveSharePct >= 55
    ? 'Heavily back-loaded after 8 PM.'
    : mPct < 15 && aPct >= 45
      ? 'Midday-anchored with light mornings.'
      : 'Well-balanced across your waking hours.';
  const spreadNote = `${isPro ? 'Protein' : 'Calories'} split <strong>${mPct}%</strong> morning (&lt;12p) · <strong>${aPct}%</strong> midday (12–8p) · <strong>${eveSharePct}%</strong> evening (8p+). ${spreadTag}`;

  const pastCutoff = avgLast >= lateCutoffM || latePct >= 25;
  const sleepNote = pastCutoff
    ? `Last bite averages <strong>${fmtMinsTo12(avgLast)}</strong> (${latePct}% of ${isPro ? 'protein' : 'calories'} after your <strong>${lateCutoffLbl}</strong> cutoff) — shifting the final meal earlier may lift overnight HRV.`
    : `Last bite averages <strong>${fmtMinsTo12(avgLast)}</strong> (${latePct}% after your <strong>${lateCutoffLbl}</strong> cutoff) — clean buffer before sleep.`;

  insightsEl.innerHTML = `
    <div class="timing-insight-card">
      <div class="timing-insight-title">${pacingTitle}</div>
      <div class="timing-insight-body">${pacingNote}</div>
    </div>
    <div class="timing-insight-card">
      <div class="timing-insight-title">Morning / Midday / Evening (8p+)</div>
      <div class="timing-insight-body">${spreadNote}</div>
    </div>
    <div class="timing-insight-card">
      <div class="timing-insight-title">Late-Meal Cutoff (${lateCutoffLbl})</div>
      <div class="timing-insight-body">${sleepNote}</div>
    </div>
  `;
}


export function renderTrendsTab() {
  document.querySelectorAll('[data-trends-subtab]').forEach(btn => {
    const on = btn.dataset.trendsSubtab === store.trendsSubTab;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  });
  updateTrendsSubArrows();
  document.getElementById('trendsSubFood').classList.toggle('hidden', store.trendsSubTab !== 'food');
  document.getElementById('trendsSubWeight').classList.toggle('hidden', store.trendsSubTab !== 'weight');
  document.getElementById('trendsSubSpending').classList.toggle('hidden', store.trendsSubTab !== 'spending');
  document.getElementById('trendsSubHeatmap').classList.toggle('hidden', store.trendsSubTab !== 'heatmap');
  document.getElementById('trendsSubTiming').classList.toggle('hidden', store.trendsSubTab !== 'timing');
  document.getElementById('trendsSubAnalysis').classList.toggle('hidden', store.trendsSubTab !== 'analysis');
  document.getElementById('trendsSubCharts').classList.toggle('hidden', store.trendsSubTab !== 'charts');
  document.getElementById('trendsSubRecaps').classList.toggle('hidden', store.trendsSubTab !== 'recaps');

  if (store.trendsSubTab === 'weight') {
    renderWeightTrendChart();
    return;
  }
  if (store.trendsSubTab === 'spending') {
    renderSpendingTab();
    return;
  }
  if (store.trendsSubTab === 'heatmap') {
    renderHeatmapTab();
    return;
  }
  if (store.trendsSubTab === 'timing') {
    renderTimingTab();
    return;
  }
  if (store.trendsSubTab === 'analysis') {
    renderAnalysisTab();
    return;
  }
  if (store.trendsSubTab === 'charts') {
    renderChartLab();
    return;
  }
  if (store.trendsSubTab === 'recaps') {
    renderRecapsTab();
    return;
  }

  populateTrendSelect();
  const range = [7, 14, 30].includes(Number(store.state.ui.trendsRange)) ? Number(store.state.ui.trendsRange) : 7;
  document.getElementById('trendsHeading').textContent = `${range}-Day Trends`;
  document.querySelectorAll('[data-trend-range]').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.trendRange) === range);
  });

  const key = document.getElementById('trendNutrientSelect').value || 'calories';
  const nu = NUTRIENT_MAP[key] || NUTRIENTS[0];
  const t = getEffectiveTarget(nu.key);
  const denom = getNutrientDenom(nu, t);
  const maxPct = (t.max && t.max > 0) ? Math.round((t.max / denom) * 100) : null;
  const pctUnit = nu.isLimit ? 'of max' : 'DV';

  document.getElementById('trendsSubheading').textContent = `Daily intake shown as % ${pctUnit} (ending ${fmtDateLabel(store.currentDate)})`;

  const points = [];
  let loggedDays = 0;
  for (let i = range - 1; i >= 0; i--) {
    const dk = shiftDateKey(store.currentDate, -i);
    const hasLog = hasDayLogs(dk) && !isDayIncomplete(dk);
    if (hasLog) loggedDays++;
    const val = calcDayNutrients(dk)[nu.key] || 0;
    const pct = Math.round((val / denom) * 100);
    const d = parseDateKey(dk);
    const short = range === 7
      ? d.toLocaleDateString(undefined, { weekday: 'short' })
      : `${d.getMonth() + 1}/${d.getDate()}`;
    points.push({
      key: dk,
      short,
      dateLabel: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      val, pct, hasLog
    });
  }

  const activeAvg = loggedDays > 0
    ? Math.round(points.filter(p => p.hasLog).reduce((a, p) => a + p.pct, 0) / loggedDays)
    : 0;
  const peak = points.reduce((m, p) => (p.pct > m.pct ? p : m), points[0]);
  document.getElementById('trendStats').innerHTML = `
    <div class="stat-tile"><div class="stat-label">Logged Days</div><div class="stat-val num">${loggedDays} / ${range}</div></div>
    <div class="stat-tile"><div class="stat-label">Avg % ${pctUnit}</div><div class="stat-val num" style="color:var(--sky);">${loggedDays ? activeAvg + '%' : '—'}</div></div>
    <div class="stat-tile"><div class="stat-label">${range}-Day Peak</div><div class="stat-val num" style="color:var(--emerald);">${loggedDays ? peak.pct + '%' : '—'}</div></div>
  `;

  const noteEl = document.getElementById('trendsEmptyNote');
  noteEl.classList.toggle('hidden', loggedDays > 1);
  noteEl.textContent = loggedDays === 0
    ? `No logged days in this ${range}-day window. Add ingredients, build a food, and tap it on the Food Log tab.`
    : `Only 1 day logged in this ${range}-day window — log more days to see your trend.`;

  const svg = document.getElementById('trendSvg');
  const shell = document.getElementById('chartShell');
  const { W, H } = syncSvgDimensions(svg, shell, 800, 290);
  const padL = 46, padR = 18, padT = 24, padB = 36;
  const innerW = Math.max(100, W - padL - padR);
  const innerH = Math.max(80, H - padT - padB);
  const yMax = Math.ceil(Math.max(120, ...points.map(p => p.pct), maxPct ? maxPct + 10 : 0) / 20) * 20;
  const xAt = i => padL + (points.length > 1 ? (i / (points.length - 1)) * innerW : innerW / 2);
  const yAt = pct => padT + innerH - (Math.min(yMax, Math.max(0, pct)) / yMax) * innerH;

  let grid = '';
  for (let s = 0; s <= 4; s++) {
    const val = Math.round((yMax / 4) * s), y = yAt(val);
    grid += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--chart-grid)" stroke-width="1"/><text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="var(--chart-axis)" font-size="11">${val}%</text>`;
  }

  let refs = '';
  if (!nu.isLimit && t.target > 0) {
    refs += `<line x1="${padL}" y1="${yAt(100)}" x2="${W - padR}" y2="${yAt(100)}" stroke="#10b981" stroke-width="1.5" stroke-dasharray="6,5" opacity="0.85"/><text x="${W - padR}" y="${yAt(100) - 6}" text-anchor="end" fill="#34d399" font-size="10.5" font-weight="700">100% ${pctUnit}</text>`;
  }
  if (maxPct && maxPct <= yMax) {
    refs += `<line x1="${padL}" y1="${yAt(maxPct)}" x2="${W - padR}" y2="${yAt(maxPct)}" stroke="#f43f5e" stroke-width="1.5" stroke-dasharray="5,5" opacity="0.85"/><text x="${W - padR}" y="${yAt(maxPct) - 6}" text-anchor="end" fill="#fb7185" font-size="10.5" font-weight="700">${nu.isLimit ? '100% Max' : `Max (${maxPct}%)`}</text>`;
  }

  const coords = points.map((p, i) => ({ x: xAt(i), y: yAt(p.pct), ...p }));
  const lineD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${yAt(0).toFixed(1)} L ${coords[0].x.toFixed(1)} ${yAt(0).toFixed(1)} Z`;

  const dotR = range === 30 ? 3.2 : (range === 14 ? 4.2 : 5.2);
  const slotW = points.length > 1 ? innerW / (points.length - 1) : innerW;
  const hitR = Math.min(14, Math.max(7, slotW * 0.45));

  const minLabelPx = range === 7 ? 42 : 48;
  const labelStep = Math.max(1, Math.ceil((points.length * minLabelPx) / innerW));
  const lastIdx = coords.length - 1;
  const labelsHtml = coords.map((c, i) => {
    const isLast = i === lastIdx;
    const show = isLast || (i % labelStep === 0 && (lastIdx - i) >= Math.max(1, Math.floor(labelStep * 0.6)));
    if (!show) return '';
    return `<text x="${c.x.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="${c.key === store.currentDate ? '#f1f5f9' : '#94a3b8'}" font-size="11" font-weight="${c.key === store.currentDate ? '700' : '500'}">${c.short}</text>`;
  }).join('');

  svg.innerHTML = `
    <defs>
      <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.01"/>
      </linearGradient>
    </defs>
    ${grid}${refs}
    <path d="${areaD}" fill="url(#areaGrad)"/>
    <path d="${lineD}" fill="none" stroke="#38bdf8" stroke-width="${range === 30 ? 2 : 2.5}" stroke-linejoin="round" stroke-linecap="round"/>
    ${coords.map((c, i) => `
      <g class="chart-pt" data-idx="${i}" style="cursor:pointer;">
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${hitR.toFixed(1)}" fill="transparent"/>
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${dotR}" fill="${!c.hasLog ? '#334155' : (maxPct && c.pct > maxPct ? '#f43f5e' : (!nu.isLimit && c.pct >= 100 ? '#10b981' : '#38bdf8'))}" stroke="var(--bg-card)" stroke-width="1.8"/>
      </g>
    `).join('')}
    ${labelsHtml}
  `;

  const tip = document.getElementById('chartTooltip');
  svg.querySelectorAll('.chart-pt').forEach(g => {
    const show = () => {
      const c = coords[parseInt(g.dataset.idx, 10)];
      tip.innerHTML = `<div style="font-weight:700;">${c.dateLabel}</div><div class="num" style="color:var(--txt-sky);">${fmtVal(c.val, nu.dec)} ${nu.unit} · <strong>${c.pct}% ${pctUnit}</strong></div>`;
      tip.style.left = `${Math.min(Math.max(8, c.x - 68), Math.max(8, W - 168))}px`;
      tip.style.top = `${Math.min(Math.max(8, c.y - 58), Math.max(8, H - 54))}px`;
      tip.classList.add('visible');
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('click', show);
    g.addEventListener('mouseleave', () => tip.classList.remove('visible'));
  });
}
