import {
  store, shiftDateKey, parseDateKey, getLogicalTodayKey, fmtVal, fmtMoney, esc, renderIcon, parseLogicalMins, fmtLateCutoffLabel
} from './store.js';
import {
  hasDayLogs, isDayIncomplete, getDayEntries, calcDayNutrients, calcDayCost, calcFoodNutrients, countBioGoals, calcAdaptiveTdee, calcMifflin, calcNavyBodyComp, calcGarminCalibration, calcGarminStats
} from './nutrition.js';
import {
  getDayGarmin
} from './sync.js';
let neatChartDays = 14;
let neatChartMetric = 'steps'; // 'steps' | 'active' | 'intensity'

const clState = {
  xKey: 'lastMealHr',
  yKey: 'hrvAvg',
  type: 'scatter', // 'scatter' | 'dual' | 'split'
  range: '30',     // '14' | '30' | '90' | 'all'
  lag: 1           // 0 = Same Day, 1 = Next Morning
};

export function renderAnalysisTab() {
  const todayTot = calcDayNutrients(store.currentDate);
  const todayHas = hasDayLogs(store.currentDate);

  let d14Count = 0, na14 = 0, k14 = 0, carb14 = 0, fib14 = 0;
  for (let i = 0; i < 14; i++) {
    const dk = shiftDateKey(store.currentDate, -i);
    if (!hasDayLogs(dk) || isDayIncomplete(dk)) continue;
    const dt = calcDayNutrients(dk);
    d14Count++;
    na14 += dt.sodium || 0;
    k14 += dt.potassium || 0;
    carb14 += dt.totalCarbs || 0;
    fib14 += dt.fiber || 0;
  }

  // ---- 1. SODIUM-TO-POTASSIUM BALANCE ----
  const tNa = todayTot.sodium || 0, tK = todayTot.potassium || 0;
  const useNa = d14Count ? (na14 / d14Count) : tNa;
  const useK = d14Count ? (k14 / d14Count) : tK;
  const kToNa = useNa > 0 ? (useK / useNa) : (useK > 0 ? 9.9 : null);
  const naToK = useK > 0 ? (useNa / useK) : null;

  const nakPill = document.getElementById('anNakPill');
  const nakBody = document.getElementById('anNakBody');
  if (!d14Count && !todayHas) {
    nakPill.textContent = 'No logs yet';
    nakBody.innerHTML = `<div class="an-badge-box">Log foods with Sodium &amp; Potassium to see your <strong>K:Na</strong> and <strong>Na:K</strong> balance. Clinical target: more Potassium than Sodium (<strong>K:Na &gt; 1.0</strong>, ideally <strong>≥ 1.5</strong>).</div>`;
  } else {
    const statusTxt = kToNa === null ? '—' : kToNa >= 1.5 ? 'Optimal (≥1.5)' : kToNa >= 1.0 ? 'Good (>1.0)' : 'Sodium-Heavy';
    const statusCol = kToNa >= 1.5 ? '#6ee7b7' : kToNa >= 1.0 ? '#7dd3fc' : '#fda4af';
    nakPill.textContent = kToNa !== null ? `K:Na ${kToNa.toFixed(2)}` : '—';
    const kShare = (useK + useNa) > 0 ? Math.round((useK / (useK + useNa)) * 100) : 50;
    const neededK = Math.max(0, Math.round(useNa - useK));
    const tipTxt = kToNa >= 1.5
      ? 'Strong cardiovascular electrolyte balance — potassium comfortably outweighs sodium.'
      : kToNa >= 1.0
        ? `Solid balance (above 1.0). Adding ~${Math.round(Math.max(0, useNa * 1.5 - useK)).toLocaleString()} mg/day Potassium reaches the ideal 1.5× zone.`
        : `Sodium currently outweighs Potassium (Na:K ${naToK ? naToK.toFixed(2) : '—'}). Adding ~<strong>${neededK.toLocaleString()} mg/day Potassium</strong> (or trimming sodium) flips you past 1.0.`;
    const topNakFoods = (store.state.foods || []).map(f => {
      const fn = calcFoodNutrients(f);
      const na = Number(fn.sodium) || 0;
      const k = Number(fn.potassium) || 0;
      const ratio = na > 0 ? (k / na) : (k > 0 ? Infinity : 0);
      return { f, na, k, ratio };
    })
      .filter(x => x.k >= 100)
      .sort((a, b) => {
        if (a.ratio === Infinity && b.ratio === Infinity) return b.k - a.k;
        if (a.ratio === Infinity) return -1;
        if (b.ratio === Infinity) return 1;
        return (b.ratio - a.ratio) || (b.k - a.k);
      })
      .slice(0, 4);

    const nakFoodRows = topNakFoods.map(x => {
      const isStrong = x.ratio >= 1.5;
      const badgeTxt = Number.isFinite(x.ratio)
        ? `${x.ratio.toFixed(1)}× K:Na${isStrong ? ' ✓' : ''}`
        : `${Math.round(x.k)}mg K · 0 Na ✓`;
      return `<div class="an-food-row"><span>${renderIcon(x.f.icon || '🍽️', 16)} ${esc(x.f.name)}</span><span class="num" style="color:${isStrong ? '#6ee7b7' : '#7dd3fc'};font-weight:750;">${badgeTxt}</span></div>`;
    }).join('');

    nakBody.innerHTML = `
      <div class="an-stat-row">
        <div class="stat-tile"><div class="stat-label">${d14Count ? '14D Avg K:Na' : 'Today K:Na'}</div><div class="stat-val num" style="color:${statusCol};">${kToNa !== null ? kToNa.toFixed(2) + '×' : '—'}</div><div style="font-size:10.5px;color:var(--text-dim);">${statusTxt}</div></div>
        <div class="stat-tile"><div class="stat-label">${d14Count ? '14D Avg Na:K' : 'Today Na:K'}</div><div class="stat-val num">${naToK !== null ? naToK.toFixed(2) : '—'}</div><div style="font-size:10.5px;color:var(--text-dim);">NHANES risk inflection &gt; 1.20</div></div>
      </div>
      <div style="margin-top:8px;">
        <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--text-muted);" class="num">
          <span style="color:var(--txt-emerald);">Potassium ${Math.round(useK).toLocaleString()} mg (${kShare}%)</span>
          <span style="color:var(--txt-rose);">Sodium ${Math.round(useNa).toLocaleString()} mg (${100 - kShare}%)</span>
        </div>
        <div class="an-ratio-track">
          <div style="width:${kShare}%;background:linear-gradient(90deg,#059669,#34d399);"></div>
          <div style="width:${100 - kShare}%;background:linear-gradient(90deg,#f43f5e,#fb7185);"></div>
        </div>
      </div>
      <div class="an-badge-box">${tipTxt}</div>
      ${nakFoodRows ? `<div class="an-food-list">${nakFoodRows}</div>` : ''}
    `;
  }

  // ---- 2. HARVARD 10:1 CARB-TO-FIBER QUALITY ----
  const useCarb = d14Count ? (carb14 / d14Count) : (todayTot.totalCarbs || 0);
  const useFib = d14Count ? (fib14 / d14Count) : (todayTot.fiber || 0);
  const cfRatio = useFib > 0 ? (useCarb / useFib) : null;

  const cfPill = document.getElementById('anCfPill');
  const cfBody = document.getElementById('anCfBody');
  const carbFoods = (store.state.foods || []).map(f => {
    const fn = calcFoodNutrients(f);
    const c = fn.totalCarbs || 0, fb = fn.fiber || 0;
    return { f, c, fb, ratio: fb > 0 ? c / fb : Infinity };
  }).filter(x => x.c >= 10);
  const passFoods = carbFoods.filter(x => x.ratio <= 10).sort((a, b) => a.ratio - b.ratio);
  const worstFoods = carbFoods.filter(x => x.ratio > 10).sort((a, b) => b.ratio - a.ratio);

  if (!d14Count && !todayHas && carbFoods.length === 0) {
    cfPill.textContent = 'No logs yet';
    cfBody.innerHTML = `<div class="an-badge-box">Log foods or add Saved Foods with carbs &amp; fiber to score your diet against the <strong>Harvard ≤ 10:1 Carb:Fiber</strong> whole-grain benchmark.</div>`;
  } else {
    const pass = cfRatio !== null && cfRatio <= 10;
    cfPill.textContent = cfRatio !== null ? `${cfRatio.toFixed(1)} : 1` : '—';
    const neededFib = Math.max(0, Math.round((useCarb / 10) - useFib));
    const foodRows = [
      ...passFoods.slice(0, 2).map(x => `<div class="an-food-row"><span>${renderIcon(x.f.icon || '🍽️', 16)} ${esc(x.f.name)}</span><span class="num" style="color:var(--txt-emerald);font-weight:750;">${x.ratio.toFixed(1)}:1 ✓</span></div>`),
      ...worstFoods.slice(0, 2).map(x => `<div class="an-food-row"><span>${renderIcon(x.f.icon || '🍽️', 16)} ${esc(x.f.name)}</span><span class="num" style="color:var(--txt-amber);font-weight:750;">${Number.isFinite(x.ratio) ? x.ratio.toFixed(1) + ':1' : 'No fiber'}</span></div>`)
    ].join('');

    cfBody.innerHTML = `
      <div class="an-stat-row">
        <div class="stat-tile"><div class="stat-label">${d14Count ? '14D Carb:Fiber' : 'Today Carb:Fiber'}</div><div class="stat-val num" style="color:${pass ? '#6ee7b7' : '#fcd34d'};">${cfRatio !== null ? cfRatio.toFixed(1) + ':1' : '—'}</div><div style="font-size:10.5px;color:var(--text-dim);">${pass ? 'Meets ≤10:1 rule ✓' : 'Target ≤10:1'}</div></div>
        <div class="stat-tile"><div class="stat-label">Saved Foods Passing</div><div class="stat-val num" style="color:var(--sky);">${passFoods.length} / ${carbFoods.length}</div><div style="font-size:10.5px;color:var(--text-dim);">Foods with ≥10g carbs</div></div>
      </div>
      <div class="an-badge-box" style="margin-top:8px;">
        ${pass
          ? `Your average carbs (${fmtVal(useCarb, 0)}g) to fiber (${fmtVal(useFib, 1)}g) hits Harvard's whole-carb benchmark.`
          : `At ${fmtVal(useCarb, 0)}g carbs/day, adding ~<strong>${neededFib}g more fiber</strong> brings your overall diet under the 10:1 threshold.`}
      </div>
      ${foodRows ? `<div class="an-food-list">${foodRows}</div>` : ''}
    `;
  }

  // ---- 3. AUTOMATED RECOMP PATTERN DECODER ----
  const ad = calcAdaptiveTdee();
  const navy = calcNavyBodyComp();
  const recompPill = document.getElementById('anRecompPill');
  const recompBody = document.getElementById('anRecompBody');

  const wLogs = navy.waistLogs || [];
  const waistDelta = wLogs.length >= 2 ? (wLogs[wLogs.length - 1].waist - wLogs[0].waist) : null;
  const wRate = ad.ready ? ad.weeklyRate : null;

  let phase = 'Collecting Data';
  let phaseCol = 'var(--text-muted)';
  let phaseDesc = 'Log at least 2 weigh-ins (7+ days apart) and 2 waist measurements to automatically decode whether weight shifts are lean tissue or fat.';

  if (wRate !== null && waistDelta !== null) {
    const wtUp = wRate >= 0.15, wtDown = wRate <= -0.15;
    const wstUp = waistDelta >= 0.3, wstDown = waistDelta <= -0.3;
    if (wtUp && !wstUp) {
      phase = 'Lean Muscle Gain'; phaseCol = '#6ee7b7';
      phaseDesc = `Scale trending <strong>+${wRate.toFixed(2)} lb/wk</strong> while waist stayed flat/down (${waistDelta >= 0 ? '+' : ''}${waistDelta.toFixed(1)}"). Textbook lean gain — keep calories &amp; protein right here.`;
    } else if (wtUp && wstUp) {
      phase = 'Surplus Running Hot'; phaseCol = '#fcd34d';
      phaseDesc = `Scale up <strong>+${wRate.toFixed(2)} lb/wk</strong> and waist up <strong>+${waistDelta.toFixed(1)}"</strong>. You may be gaining faster than muscle can synthesize — consider trimming surplus by ~150–200 kcal.`;
    } else if (!wtUp && !wtDown && wstDown) {
      phase = 'Body Recomposition'; phaseCol = '#7dd3fc';
      phaseDesc = `Weight holding steady (${wRate >= 0 ? '+' : ''}${wRate.toFixed(2)} lb/wk) while waist dropped <strong>${waistDelta.toFixed(1)}"</strong> — losing fat while adding lean mass.`;
    } else if (wtDown && wstDown) {
      phase = 'Clean Fat Loss'; phaseCol = '#6ee7b7';
      phaseDesc = `Scale down <strong>${wRate.toFixed(2)} lb/wk</strong> and waist down <strong>${waistDelta.toFixed(1)}"</strong>. Fat loss is tracking cleanly.`;
    } else if (wtDown && !wstDown) {
      phase = 'Watch Lean Mass'; phaseCol = '#fda4af';
      phaseDesc = `Scale trending down (${wRate.toFixed(2)} lb/wk) without waist dropping yet (${waistDelta >= 0 ? '+' : ''}${waistDelta.toFixed(1)}"). Could be water shift — keep protein high and check again in 2 weeks.`;
    } else {
      phase = 'Holding Steady'; phaseCol = '#7dd3fc';
      phaseDesc = `Both weight (${wRate >= 0 ? '+' : ''}${wRate.toFixed(2)} lb/wk) and waist (${waistDelta >= 0 ? '+' : ''}${waistDelta.toFixed(1)}") are stable — true maintenance.`;
    }
  }

  recompPill.textContent = phase;
  recompBody.innerHTML = `
    <div class="an-stat-row">
      <div class="stat-tile"><div class="stat-label">Waist-to-Height</div><div class="stat-val num" style="color:${navy.whtr && navy.whtr < 0.5 ? '#6ee7b7' : '#fcd34d'};">${navy.whtr ? navy.whtr.toFixed(2) : '—'}</div><div style="font-size:10.5px;color:var(--text-dim);">${navy.whtr ? (navy.whtr < 0.5 ? 'Healthy (<0.50 ✓)' : 'Target <0.50') : 'Log height + waist'}</div></div>
      <div class="stat-tile"><div class="stat-label">Waist Δ / Wt Rate</div><div class="stat-val num" style="font-size:13.5px;">${waistDelta !== null ? `${waistDelta >= 0 ? '+' : ''}${waistDelta.toFixed(1)}"` : '—'} · ${wRate !== null ? `${wRate >= 0 ? '+' : ''}${wRate.toFixed(2)}/wk` : '—'}</div><div style="font-size:10.5px;color:var(--text-dim);">${wLogs.length} waist · ${ad.count} weigh-in${ad.count === 1 ? '' : 's'}</div></div>
    </div>
    <div class="an-badge-box" style="margin-top:8px;border-color:${phase === 'Collecting Data' ? 'var(--border)' : phaseCol};">
      <div style="font-weight:800;color:${phaseCol};margin-bottom:3px;">${phase}</div>
      <div>${phaseDesc}</div>
    </div>
  `;

  // ---- 4. U.S. NAVY BODY FAT % & LEAN MASS ----
  const navyPill = document.getElementById('anNavyPill');
  const navyBody = document.getElementById('anNavyBody');
  const mif = calcMifflin();

  if (!navy.ready) {
    navyPill.textContent = 'Needs Waist + Neck';
    const missing = [];
    if (!navy.heightIn) missing.push('Height (Profile)');
    if (!navy.waist) missing.push('Waist (Weight Log)');
    if (!navy.neck) missing.push('Neck (Weight Log)');
    navyBody.innerHTML = `
      <div class="an-stat-row">
        <div class="stat-tile"><div class="stat-label">Est. Body Fat %</div><div class="stat-val num">—</div></div>
        <div class="stat-tile"><div class="stat-label">Lean Body Mass</div><div class="stat-val num">—</div></div>
      </div>
      <div class="an-badge-box" style="margin-top:8px;">
        Still needed: <strong>${missing.join(', ') || 'Waist > Neck'}</strong>. Log Waist &amp; Neck in the Profile Weight Log card to unlock U.S. Navy BF%, FFMI, and Katch-McArdle TDEE.
      </div>
    `;
  } else {
    navyPill.textContent = `${navy.bfPct.toFixed(1)}% BF`;
    const tdeeDiff = (navy.katchTdee && mif.tdee) ? (navy.katchTdee - mif.tdee) : null;
    navyBody.innerHTML = `
      <div class="an-stat-row">
        <div class="stat-tile"><div class="stat-label">U.S. Navy Body Fat</div><div class="stat-val num" style="color:var(--sky);">${navy.bfPct.toFixed(1)}%</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${navy.fatMassLb ? fmtVal(navy.fatMassLb, 1) + ' lb fat mass' : 'Add weight for lbs'}</div></div>
        <div class="stat-tile"><div class="stat-label">Lean Body Mass</div><div class="stat-val num" style="color:var(--emerald);">${navy.lbmLb ? fmtVal(navy.lbmLb, 1) + ' lb' : '—'}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${navy.normFfmi ? 'Norm. FFMI: ' + navy.normFfmi.toFixed(1) : 'Log weight'}</div></div>
      </div>
      <div class="an-badge-box" style="margin-top:8px;">
        <strong>Katch-McArdle Lean-Mass TDEE:</strong> ${navy.katchTdee ? `<strong class="num" style="color:var(--txt-emerald);">${navy.katchTdee.toLocaleString()} kcal</strong> (BMR ${navy.katchBmr.toLocaleString()} kcal)` : 'Add weight to compute'}${tdeeDiff !== null ? ` — ${tdeeDiff >= 0 ? '+' : ''}${tdeeDiff} kcal vs. Mifflin-St Jeor` : ''}.
        <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">Latest inputs: Waist ${fmtVal(navy.waist, 1)}" · Neck ${fmtVal(navy.neck, 1)}" · Height ${Math.floor(navy.heightIn / 12)}'${Math.round(navy.heightIn % 12)}"</div>
      </div>
    `;
  }

  // ---- 5. GARMIN BURN VS. REAL ADAPTIVE TDEE CALIBRATION ----
  const cal = calcGarminCalibration();
  const todayG = getDayGarmin(store.currentDate);
  const gTdeePill = document.getElementById('anGarminTdeePill');
  const gTdeeBody = document.getElementById('anGarminTdeeBody');
  if (!cal.days && !todayG) {
    gTdeePill.textContent = 'Not synced';
    gTdeeBody.innerHTML = `<div class="an-badge-box">Configure your Cloudflare Worker in <strong>Settings</strong> and tap <strong>Sync Garmin</strong> to calibrate Garmin's daily burn against your Real Adaptive TDEE.</div>`;
  } else {
    const offTxt = cal.ready ? `${cal.personalOffset >= 0 ? '+' : ''}${cal.personalOffset} kcal/d` : 'Needs Adaptive TDEE';
    gTdeePill.textContent = cal.ready ? `Offset ${offTxt}` : `${cal.days} full day${cal.days === 1 ? '' : 's'}`;
    const note = cal.ready
      ? (Math.abs(cal.personalOffset) < 60
          ? `Your Garmin watch is remarkably accurate for you (within <strong>${Math.abs(cal.personalOffset)} kcal/day</strong> of your weight-verified TDEE).`
          : cal.personalOffset < 0
            ? `Garmin currently <strong>overestimates</strong> your daily burn by ~<strong>${Math.abs(cal.personalOffset)} kcal/day</strong> vs. your real weight-tracked TDEE.`
            : `Garmin currently <strong>underestimates</strong> your daily burn by ~<strong>${cal.personalOffset} kcal/day</strong> vs. your real weight-tracked TDEE.`)
      : `Collected ${cal.days} completed Garmin day${cal.days === 1 ? '' : 's'} (excluding partial today). Once Real Adaptive TDEE unlocks (2+ weigh-ins across 7+ days + 4+ food days), your personal watch offset appears here.`;
    gTdeeBody.innerHTML = `
      <div class="an-stat-row">
        <div class="stat-tile"><div class="stat-label">Garmin Avg Burn</div><div class="stat-val num" style="color:var(--sky);">${cal.avgGarminBurn ? cal.avgGarminBurn.toLocaleString() + ' kcal' : '—'}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${cal.avgActiveBurn !== null ? cal.avgActiveBurn.toLocaleString() + ' active/d' : 'Completed days'}</div></div>
        <div class="stat-tile"><div class="stat-label">Real TDEE / Offset</div><div class="stat-val num" style="color:${cal.ready ? '#6ee7b7' : 'var(--text-muted)'};">${cal.realTdee ? cal.realTdee.toLocaleString() : '—'}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${offTxt}</div></div>
      </div>
      <div class="an-badge-box" style="margin-top:8px;">${note}</div>
    `;
  }

  // ---- 6. HRV & RHR FUEL-TO-RECOVERY PANEL ----
  const gs = calcGarminStats();
  const cutLbl = fmtLateCutoffLabel(gs.lateCutoffM);
  const gRecPill = document.getElementById('anGarminRecovPill');
  const gRecBody = document.getElementById('anGarminRecovBody');
  if (!gs.hrvCount && !gs.rhrCount) {
    gRecPill.textContent = 'Not synced';
    gRecBody.innerHTML = `<div class="an-badge-box">Sync your Garmin watch to compare next-morning <strong>HRV</strong> &amp; <strong>RHR</strong> across meal timing (cutoff ${cutLbl}), daily fueling status, and high-activity recovery.</div>`;
  } else {
    const lh = gs.latestHrv;
    const balLow = lh?.hrvBalLow || null;
    const balHigh = lh?.hrvBalHigh || null;
    const hrvLow = (balLow && gs.hrv7 && gs.hrv7 < balLow) || (lh?.hrvStatus === 'LOW');
    const rhrUp = (gs.rhr7 && gs.rhr30 && (gs.rhr7 - gs.rhr30) >= 3);
    const statusLabel = (hrvLow && rhrUp) ? 'Recovery Debt' : hrvLow ? 'HRV Below Range' : 'Balanced';
    const statusCol = (hrvLow && rhrUp) ? '#fda4af' : hrvLow ? '#fcd34d' : '#6ee7b7';
    gRecPill.textContent = statusLabel;

    const fmtPair = (hrv, rhr) => `${hrv !== null && hrv !== undefined ? hrv + ' ms' : '—'} / ${rhr !== null && rhr !== undefined ? rhr + ' bpm' : '—'}`;
    const fmtDelta = (hA, hB, rA, rB) => {
      const parts = [];
      if (Number.isFinite(hA) && Number.isFinite(hB)) {
        const d = hA - hB;
        parts.push(`<span style="color:${d >= 0 ? '#6ee7b7' : '#fda4af'};font-weight:750;">${d >= 0 ? '+' : ''}${d} ms HRV</span>`);
      }
      if (Number.isFinite(rA) && Number.isFinite(rB)) {
        const d = rA - rB;
        parts.push(`<span style="color:${d <= 0 ? '#6ee7b7' : '#fda4af'};font-weight:750;">${d >= 0 ? '+' : ''}${d} bpm RHR</span>`);
      }
      return parts.length ? ` (${parts.join(', ')})` : '';
    };

    // Row 1: Meal Timing (Early < cutoff vs Late >= cutoff)
    const mc = gs.mealCorr;
    let mealRowBody = `Log food timestamps alongside synced nights to compare <strong>&lt;${cutLbl}</strong> vs. <strong>≥${cutLbl}</strong> recovery.`;
    if (mc.earlyN >= 2 && mc.lateN >= 2) {
      mealRowBody = `Early (&lt;${cutLbl}, ${mc.earlyN}n): <strong>${fmtPair(mc.earlyHrv, mc.earlyRhr)}</strong> · Late (≥${cutLbl}, ${mc.lateN}n): <strong>${fmtPair(mc.lateHrv, mc.lateRhr)}</strong>${fmtDelta(mc.lateHrv, mc.earlyHrv, mc.lateRhr, mc.earlyRhr)}`;
    } else if (mc.earlyN + mc.lateN > 0) {
      mealRowBody = `Collecting data (${mc.earlyN} early, ${mc.lateN} late — needs ≥2 nights each).`;
    }

    // Row 2: Fueling Status (Under-Fueled vs Min/Goal Met vs Surplus)
    const fc = gs.fuelCorr || { underN: 0, hitN: 0, overN: 0 };
    const fuelBucketsReady = [fc.underN >= 2, fc.hitN >= 2, fc.overN >= 2].filter(Boolean).length;
    let fuelRowBody = `Log full days alongside Garmin sleep to compare <strong>Under-Fueled</strong> vs. <strong>Fueled</strong> vs. <strong>Surplus</strong> overnight recovery.`;
    if (fuelBucketsReady >= 2) {
      const segs = [];
      if (fc.underN >= 2) segs.push(`Under (${fc.underN}n): <strong>${fmtPair(fc.underHrv, fc.underRhr)}</strong>`);
      if (fc.hitN >= 2) segs.push(`Fueled (${fc.hitN}n): <strong>${fmtPair(fc.hitHrv, fc.hitRhr)}</strong>`);
      if (fc.overN >= 2) segs.push(`Surplus (${fc.overN}n): <strong>${fmtPair(fc.overHrv, fc.overRhr)}</strong>`);
      const deltaStr = (fc.hitN >= 2 && fc.underN >= 2)
        ? fmtDelta(fc.hitHrv, fc.underHrv, fc.hitRhr, fc.underRhr)
        : '';
      fuelRowBody = `${segs.join(' · ')}${deltaStr}`;
    } else if (fc.underN + fc.hitN + fc.overN > 0) {
      fuelRowBody = `Collecting data (${fc.underN} under, ${fc.hitN} fueled${fc.overN ? `, ${fc.overN} surplus` : ''} — needs ≥2 nights in 2+ buckets).`;
    }

    // Row 3: High-Activity Recovery (High Garmin burn days: Fueled vs Under-Fueled)
    const af = gs.activityFuelCorr || { fueledN: 0, underN: 0, hiActThresh: 450 };
    const threshLbl = Math.round(af.hiActThresh || 450).toLocaleString();
    let actRowBody = `Tracks nights after high-burn days (<strong>≥${threshLbl} active kcal</strong>) when Fueled vs. Under-Fueled.`;
    if (af.fueledN >= 2 && af.underN >= 2) {
      actRowBody = `Fueled (${af.fueledN}n): <strong>${fmtPair(af.fueledHrv, af.fueledRhr)}</strong> · Under-Fueled (${af.underN}n): <strong>${fmtPair(af.underHrv, af.underRhr)}</strong>${fmtDelta(af.fueledHrv, af.underHrv, af.fueledRhr, af.underRhr)}`;
    } else if (af.fueledN + af.underN > 0) {
      actRowBody = `Collecting high-burn nights ≥${threshLbl} active kcal (${af.fueledN} fueled, ${af.underN} under-fueled — needs ≥2 each).`;
    }

    gRecBody.innerHTML = `
      <div class="an-stat-row">
        <div class="stat-tile"><div class="stat-label">Latest / 7D HRV</div><div class="stat-val num" style="color:${statusCol};">${lh ? lh.hrvAvg + ' ms' : '—'} <span style="font-size:12px;color:var(--text-muted);">(${gs.hrv7 ?? '—'} 7d)</span></div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${balLow && balHigh ? `Balanced: ${balLow}–${balHigh} ms` : (gs.hrv30 ? `30D avg: ${gs.hrv30} ms` : 'Baseline building')}</div></div>
        <div class="stat-tile"><div class="stat-label">Latest / 30D RHR</div><div class="stat-val num" style="color:${rhrUp ? '#fda4af' : 'var(--sky)'};">${gs.latestRhr ? gs.latestRhr.rhr + ' bpm' : '—'}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">7D: ${gs.rhr7 ?? '—'} · 30D: ${gs.rhr30 ?? '—'} bpm</div></div>
      </div>
      <div class="an-recov-list">
        <div class="an-recov-row">
          <div class="an-recov-row-title">Meal Timing (Cutoff ${cutLbl})</div>
          <div class="num">${mealRowBody}</div>
        </div>
        <div class="an-recov-row">
          <div class="an-recov-row-title">Fueling Status (Min/Goal vs. Under)</div>
          <div class="num">${fuelRowBody}</div>
        </div>
        <div class="an-recov-row">
          <div class="an-recov-row-title">High-Activity Recovery (≥${threshLbl} active kcal)</div>
          <div class="num">${actRowBody}</div>
        </div>
      </div>
    `;
  }

  // ---- 7. NEAT STEP-DROP DETECTOR & WEEKLY INTENSITY MINUTES ----
  const gNeatPill = document.getElementById('anGarminNeatPill');
  const gNeatBody = document.getElementById('anGarminNeatBody');
  if (!gs.totalSyncedDays) {
    gNeatPill.textContent = 'Not synced';
    gNeatBody.innerHTML = `<div class="an-badge-box">Sync your Garmin watch to monitor 7D vs. 30D walking NEAT (catches unconscious step drops during a cut) and passive weekly Intensity Minutes (150 min WHO target).</div>`;
  } else {
    const intPct = Math.min(100, Math.round((gs.wkEqMins / 150) * 100));
    const dropAlert = gs.neatDropPct !== null && gs.neatDropPct <= -15;
    gNeatPill.textContent = dropAlert ? `NEAT ${gs.neatDropPct}%` : `${gs.wkEqMins} / 150m`;
    const neatNote = dropAlert
      ? `<strong>NEAT Drop Alert:</strong> Your 7D steps (${gs.steps7.toLocaleString()}/d) are down <strong>${Math.abs(gs.neatDropPct)}%</strong> vs. your 30D baseline (${gs.steps30.toLocaleString()}/d). Watch for hidden calorie-burn drift.`
      : gs.neatDropPct !== null
        ? `Walking NEAT is ${gs.neatDropPct >= 0 ? `up <strong>+${gs.neatDropPct}%</strong>` : `within <strong>${Math.abs(gs.neatDropPct)}%</strong>`} of your 30D baseline (${gs.steps30.toLocaleString()}/d).`
        : `Building 30D step baseline (${gs.st30Count} completed day${gs.st30Count === 1 ? '' : 's'} synced so far).`;
    gNeatBody.innerHTML = `
      <div class="an-stat-row">
        <div class="stat-tile"><div class="stat-label">7D vs. 30D Steps</div><div class="stat-val num" style="color:${dropAlert ? '#fcd34d' : 'var(--sky)'};">${gs.steps7 !== null ? gs.steps7.toLocaleString() : '—'}</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">30D avg: ${gs.steps30 !== null ? gs.steps30.toLocaleString() : '—'}/d</div></div>
        <div class="stat-tile"><div class="stat-label">Week Intensity Min</div><div class="stat-val num" style="color:${gs.wkEqMins >= 150 ? '#6ee7b7' : 'var(--text)'};">${gs.wkEqMins} / 150</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${gs.wkMod}m mod · ${gs.wkVig}m vig (2×) · ${intPct}%</div></div>
      </div>
      <div class="neat-chart-controls">
        <div class="seg-group" role="group" aria-label="Activity metric">
          <button type="button" class="seg-btn${neatChartMetric === 'steps' ? ' active' : ''}" data-neat-metric="steps">Steps</button>
          <button type="button" class="seg-btn${neatChartMetric === 'active' ? ' active' : ''}" data-neat-metric="active">Active kcal</button>
          <button type="button" class="seg-btn${neatChartMetric === 'intensity' ? ' active' : ''}" data-neat-metric="intensity">Intensity</button>
        </div>
        <div class="seg-group" role="group" aria-label="Activity range">
          <button type="button" class="seg-btn${neatChartDays === 7 ? ' active' : ''}" data-neat-days="7">7D</button>
          <button type="button" class="seg-btn${neatChartDays === 14 ? ' active' : ''}" data-neat-days="14">14D</button>
          <button type="button" class="seg-btn${neatChartDays === 30 ? ' active' : ''}" data-neat-days="30">30D</button>
        </div>
      </div>
      <div class="chart-shell neat-chart-shell" id="neatChartShell">
        <svg id="neatChartSvg"></svg>
        <div class="chart-tooltip" id="neatChartTooltip"></div>
      </div>
      <div class="an-badge-box" style="margin-top:8px;">${neatNote}</div>
    `;

    gNeatBody.querySelectorAll('[data-neat-metric]').forEach(btn => {
      btn.addEventListener('click', () => { neatChartMetric = btn.dataset.neatMetric; renderAnalysisTab(); });
    });
    gNeatBody.querySelectorAll('[data-neat-days]').forEach(btn => {
      btn.addEventListener('click', () => { neatChartDays = Number(btn.dataset.neatDays) || 14; renderAnalysisTab(); });
    });
    renderNeatActivityChart(gs);
  }

}

function renderNeatActivityChart(gs) {
  const svg = document.getElementById('neatChartSvg');
  const tip = document.getElementById('neatChartTooltip');
  const shell = document.getElementById('neatChartShell');
  if (!svg || !shell) return;

  const todayKey = getLogicalTodayKey();
  const pts = [];
  for (let i = neatChartDays - 1; i >= 0; i--) {
    const dk = shiftDateKey(todayKey, -i);
    const g = getDayGarmin(dk);
    let val = null;
    if (g) {
      if (neatChartMetric === 'steps' && Number.isFinite(Number(g.steps))) val = Number(g.steps);
      else if (neatChartMetric === 'active' && Number.isFinite(Number(g.activeCals))) val = Number(g.activeCals);
      else if (neatChartMetric === 'intensity' && (Number.isFinite(Number(g.modMins)) || Number.isFinite(Number(g.vigMins)))) {
        val = (Number(g.modMins) || 0) + (Number(g.vigMins) || 0) * 2;
      }
    }
    const dObj = parseDateKey(dk);
    const lbl = dObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    pts.push({ dk, lbl, val });
  }

  const validVals = pts.map(p => p.val).filter(v => v !== null && v >= 0);
  const baseline = neatChartMetric === 'steps' ? (gs.steps30 || null)
    : neatChartMetric === 'intensity' ? 22
    : (validVals.length ? Math.round(validVals.reduce((a, b) => a + b, 0) / validVals.length) : null);

  const W = 520, H = 156;
  const padL = 42, padR = 12, padT = 14, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(10, ...validVals, baseline || 0) * 1.15;

  const yOf = v => padT + plotH - (Math.max(0, v) / maxVal) * plotH;
  const fmtTick = v => neatChartMetric === 'steps'
    ? (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v)))
    : String(Math.round(v));

  let html = '';
  for (const frac of [0, 0.5, 1]) {
    const y = padT + plotH * (1 - frac);
    const tv = maxVal * frac;
    html += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-width="1"/>`;
    html += `<text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--chart-axis)" font-size="9.5">${fmtTick(tv)}</text>`;
  }

  if (baseline && baseline > 0) {
    const by = yOf(baseline);
    html += `<line x1="${padL}" y1="${by.toFixed(1)}" x2="${W - padR}" y2="${by.toFixed(1)}" stroke="var(--txt-amber)" stroke-dasharray="4 3" stroke-width="1.2" opacity="0.75"/>`;
  }

  const slotW = plotW / Math.max(1, pts.length);
  const barW = Math.max(4, Math.min(26, slotW * 0.68));
  const barCol = neatChartMetric === 'steps' ? '#38bdf8' : (neatChartMetric === 'active' ? '#fb923c' : '#10b981');
  const labelEvery = pts.length <= 7 ? 1 : (pts.length <= 14 ? 2 : 5);

  pts.forEach((p, idx) => {
    const cx = padL + slotW * idx + slotW / 2;
    if (p.val !== null && p.val > 0) {
      const y = yOf(p.val);
      const bh = Math.max(2, padT + plotH - y);
      const fill = (baseline && p.val >= baseline) ? barCol : `color-mix(in srgb, ${barCol} 55%, #334155)`;
      html += `<rect class="neat-bar" data-neat-idx="${idx}" x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${fill}" style="cursor:pointer;"/>`;
    } else {
      html += `<rect data-neat-idx="${idx}" x="${(cx - barW / 2).toFixed(1)}" y="${(padT + plotH - 3).toFixed(1)}" width="${barW.toFixed(1)}" height="3" rx="1.5" fill="rgba(148,163,184,0.18)"/>`;
    }
    if (idx % labelEvery === 0 || idx === pts.length - 1) {
      html += `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="var(--chart-axis)" font-size="9">${esc(p.lbl)}</text>`;
    }
  });

  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = html;

  const unitStr = neatChartMetric === 'steps' ? 'steps' : (neatChartMetric === 'active' ? 'active kcal' : 'intensity min');
  svg.querySelectorAll('[data-neat-idx]').forEach(el => {
    const show = () => {
      const p = pts[Number(el.dataset.neatIdx)];
      if (!p || !tip) return;
      tip.innerHTML = `<strong>${esc(p.lbl)}</strong><br/>${p.val !== null ? `${Math.round(p.val).toLocaleString()} ${unitStr}` : 'No watch sync'}`;
      tip.classList.add('show');
      const rect = el.getBoundingClientRect();
      const sRect = shell.getBoundingClientRect();
      tip.style.left = `${Math.min(Math.max(55, rect.left - sRect.left + rect.width / 2), sRect.width - 55)}px`;
      tip.style.top = `${Math.max(8, rect.top - sRect.top - 10)}px`;
    };
    el.addEventListener('mouseenter', show);
    el.addEventListener('click', show);
    el.addEventListener('mouseleave', () => tip && tip.classList.remove('show'));
  });
}

/* ==================== CUSTOM CHART LAB & CORRELATION EXPLORER ==================== */
const CL_METRICS = [
  // Nutrition
  { key: 'calories',      label: 'Calories (kcal)',        group: 'Nutrition', fmt: v => `${Math.round(v).toLocaleString()} kcal`, short: v => String(Math.round(v)) },
  { key: 'protein',       label: 'Protein (g)',            group: 'Nutrition', fmt: v => `${fmtVal(v, 0)}g`, short: v => `${Math.round(v)}g` },
  { key: 'totalCarbs',    label: 'Carbs (g)',              group: 'Nutrition', fmt: v => `${fmtVal(v, 0)}g`, short: v => `${Math.round(v)}g` },
  { key: 'totalFat',      label: 'Total Fat (g)',          group: 'Nutrition', fmt: v => `${fmtVal(v, 0)}g`, short: v => `${Math.round(v)}g` },
  { key: 'fiber',         label: 'Fiber (g)',              group: 'Nutrition', fmt: v => `${fmtVal(v, 1)}g`, short: v => `${Math.round(v)}g` },
  { key: 'sodium',        label: 'Sodium (mg)',            group: 'Nutrition', fmt: v => `${Math.round(v).toLocaleString()} mg`, short: v => `${Math.round(v)}` },
  { key: 'potassium',     label: 'Potassium (mg)',         group: 'Nutrition', fmt: v => `${Math.round(v).toLocaleString()} mg`, short: v => `${Math.round(v)}` },
  { key: 'kToNa',         label: 'K:Na Ratio',             group: 'Nutrition', fmt: v => `${v.toFixed(2)}×`, short: v => `${v.toFixed(1)}×` },
  { key: 'addedSugars',   label: 'Added Sugars (g)',       group: 'Nutrition', fmt: v => `${fmtVal(v, 1)}g`, short: v => `${Math.round(v)}g` },
  { key: 'satFat',        label: 'Saturated Fat (g)',      group: 'Nutrition', fmt: v => `${fmtVal(v, 1)}g`, short: v => `${Math.round(v)}g` },
  // Daily XP & Behavior
  { key: 'bioMins',       label: 'Bio Mins Met (/15)',     group: 'Daily XP',  fmt: v => `${fmtVal(v, 1)} / 15`, short: v => fmtVal(v, 0) },
  { key: 'bioGoals',      label: 'Bio Goals Met (/15)',    group: 'Daily XP',  fmt: v => `${fmtVal(v, 1)} / 15`, short: v => fmtVal(v, 0) },
  { key: 'bioOvers',      label: 'Bio Overs (/15)',        group: 'Daily XP',  fmt: v => `${fmtVal(v, 1)} over`, short: v => fmtVal(v, 0) },
  { key: 'spend',         label: 'Daily Spend ($)',        group: 'Behavior',  fmt: v => fmtMoney(v), short: v => `$${Math.round(v)}` },
  { key: 'lastMealHr',    label: 'Last Meal Hour',         group: 'Behavior',  fmt: v => fmtHourDecimal(v), short: v => `${Math.floor(v) % 24}h` },
  { key: 'mealCount',     label: 'Entries Logged',         group: 'Behavior',  fmt: v => `${fmtVal(v, 0)} entries`, short: v => String(Math.round(v)) },
  // Body & Garmin
  { key: 'weight',        label: 'Body Weight (lb)',       group: 'Body',      fmt: v => `${v.toFixed(1)} lb`, short: v => v.toFixed(1) },
  { key: 'steps',         label: 'Garmin Steps',           group: 'Garmin',    fmt: v => `${Math.round(v).toLocaleString()} steps`, short: v => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)) },
  { key: 'activeCals',    label: 'Garmin Active Burn',     group: 'Garmin',    fmt: v => `${Math.round(v).toLocaleString()} kcal`, short: v => String(Math.round(v)) },
  { key: 'totalCals',     label: 'Garmin Total Burn',      group: 'Garmin',    fmt: v => `${Math.round(v).toLocaleString()} kcal`, short: v => String(Math.round(v)) },
  { key: 'intensityMins', label: 'Garmin Intensity Min',   group: 'Garmin',    fmt: v => `${Math.round(v)} min`, short: v => `${Math.round(v)}m` },
  { key: 'hrvAvg',        label: 'Garmin HRV (ms)',        group: 'Garmin',    fmt: v => `${Math.round(v)} ms`, short: v => `${Math.round(v)}` },
  { key: 'rhr',           label: 'Garmin Resting HR',      group: 'Garmin',    fmt: v => `${Math.round(v)} bpm`, short: v => `${Math.round(v)}` }
];
const CL_METRIC_MAP = Object.fromEntries(CL_METRICS.map(m => [m.key, m]));

const CL_PRESETS = [
  { label: 'Late Meal → HRV',   x: 'lastMealHr', y: 'hrvAvg',     type: 'scatter', lag: 1 },
  { label: 'Cal vs. Burn',      x: 'calories',   y: 'totalCals',  type: 'dual',    lag: 0 },
  { label: 'Protein → Goals',   x: 'protein',    y: 'bioGoals',   type: 'scatter', lag: 0 },
  { label: 'Sodium → Weight',   x: 'sodium',     y: 'weight',     type: 'scatter', lag: 1 },
  { label: 'Steps → HRV',       x: 'steps',      y: 'hrvAvg',     type: 'split',   lag: 1 },
  { label: 'Spend vs. Protein', x: 'spend',      y: 'protein',    type: 'scatter', lag: 0 }
];

function fmtHourDecimal(hr) {
  const mins = Math.round(hr * 60);
  const clamped = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

function getDailyMetricValue(dk, key, wtByDate) {
  const hasFood = hasDayLogs(dk) && !isDayIncomplete(dk);
  const g = getDayGarmin(dk);
  if (key === 'weight') return wtByDate[dk] ?? null;
  if (key === 'steps') return (g && Number.isFinite(Number(g.steps)) && Number(g.steps) > 0) ? Number(g.steps) : null;
  if (key === 'activeCals') return (g && Number.isFinite(Number(g.activeCals))) ? Number(g.activeCals) : null;
  if (key === 'totalCals') return (g && Number.isFinite(Number(g.totalCals)) && Number(g.totalCals) > 0) ? Number(g.totalCals) : null;
  if (key === 'intensityMins') return (g && (Number.isFinite(Number(g.modMins)) || Number.isFinite(Number(g.vigMins)))) ? ((Number(g.modMins) || 0) + (Number(g.vigMins) || 0) * 2) : null;
  if (key === 'hrvAvg') return (g && Number.isFinite(Number(g.hrvAvg)) && Number(g.hrvAvg) > 0) ? Number(g.hrvAvg) : null;
  if (key === 'rhr') return (g && Number.isFinite(Number(g.rhr)) && Number(g.rhr) > 0) ? Number(g.rhr) : null;

  if (!hasFood) return null;
  if (key === 'spend') return calcDayCost(dk);
  if (key === 'mealCount') return getDayEntries(dk).length;
  if (key === 'lastMealHr') {
    const mins = getDayEntries(dk).map(e => parseLogicalMins(e.timestamp)).filter(Number.isFinite);
    return mins.length ? Math.max(...mins) / 60 : null;
  }
  const dt = calcDayNutrients(dk);
  if (key === 'kToNa') return (dt.sodium > 0 && dt.potassium > 0) ? (dt.potassium / dt.sodium) : null;
  if (key === 'bioMins' || key === 'bioGoals' || key === 'bioOvers') {
    const bio = countBioGoals(dt, true, dk);
    if (key === 'bioMins') return bio.minMet;
    if (key === 'bioGoals') return bio.goalMet;
    return bio.overCount || 0;
  }
  return Number.isFinite(Number(dt[key])) ? Number(dt[key]) : null;
}

export function computeCorrelationStats(pairs) {
  const n = pairs.length;
  if (n < 2) return { n, r: null, r2: null, slope: 0, intercept: 0, strength: 'Need ≥2 days' };
  const mx = pairs.reduce((a, p) => a + p.x, 0) / n;
  const my = pairs.reduce((a, p) => a + p.y, 0) / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (const p of pairs) {
    const dx = p.x - mx;
    const dy = p.y - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 === 0 || dy2 === 0) return { n, r: 0, r2: 0, slope: 0, intercept: my, strength: 'Flat (no variance)' };
  const r = Math.max(-1, Math.min(1, num / Math.sqrt(dx2 * dy2)));
  const slope = num / dx2;
  const intercept = my - slope * mx;
  const ar = Math.abs(r);
  const dir = r >= 0 ? 'Positive' : 'Negative';
  const strength = n < 4 ? 'Early signal' : ar >= 0.6 ? `Strong ${dir}` : ar >= 0.35 ? `Moderate ${dir}` : ar >= 0.18 ? `Mild ${dir}` : 'No clear link';
  return { n, r, r2: r * r, slope, intercept, strength };
}

let clInitialized = false;
function initChartLabControls() {
  if (clInitialized) return;
  const selX = document.getElementById('clMetricX');
  const selY = document.getElementById('clMetricY');
  if (!selX || !selY) return;
  clInitialized = true;

  const groups = [...new Set(CL_METRICS.map(m => m.group))];
  const optsHtml = groups.map(grp => {
    const opts = CL_METRICS.filter(m => m.group === grp)
      .map(m => `<option value="${m.key}">${esc(m.label)}</option>`).join('');
    return `<optgroup label="${esc(grp)}">${opts}</optgroup>`;
  }).join('');
  selX.innerHTML = optsHtml;
  selY.innerHTML = optsHtml;

  selX.addEventListener('change', () => { clState.xKey = selX.value; renderChartLab(); });
  selY.addEventListener('change', () => { clState.yKey = selY.value; renderChartLab(); });
  document.getElementById('clSwapBtn')?.addEventListener('click', () => {
    const tmp = clState.xKey;
    clState.xKey = clState.yKey;
    clState.yKey = tmp;
    renderChartLab();
  });
  document.querySelectorAll('[data-cl-type]').forEach(btn => {
    btn.addEventListener('click', () => { clState.type = btn.dataset.clType; renderChartLab(); });
  });
  document.querySelectorAll('[data-cl-range]').forEach(btn => {
    btn.addEventListener('click', () => { clState.range = btn.dataset.clRange; renderChartLab(); });
  });
  document.querySelectorAll('[data-cl-lag]').forEach(btn => {
    btn.addEventListener('click', () => { clState.lag = Number(btn.dataset.clLag) || 0; renderChartLab(); });
  });
}

export function renderChartLab() {
  initChartLabControls();
  const svg = document.getElementById('chartLabSvg');
  const tip = document.getElementById('chartLabTooltip');
  const shell = document.getElementById('chartLabShell');
  const insightEl = document.getElementById('chartLabInsight');
  const corrPill = document.getElementById('chartLabCorrPill');
  const presetsEl = document.getElementById('chartLabPresets');
  if (!svg || !shell) return;

  // Sync control UI
  const selX = document.getElementById('clMetricX');
  const selY = document.getElementById('clMetricY');
  if (selX) selX.value = clState.xKey;
  if (selY) selY.value = clState.yKey;
  document.querySelectorAll('[data-cl-type]').forEach(b => b.classList.toggle('active', b.dataset.clType === clState.type));
  document.querySelectorAll('[data-cl-range]').forEach(b => b.classList.toggle('active', b.dataset.clRange === clState.range));
  document.querySelectorAll('[data-cl-lag]').forEach(b => b.classList.toggle('active', Number(b.dataset.clLag) === clState.lag));

  if (presetsEl) {
    presetsEl.innerHTML = CL_PRESETS.map((pr, idx) => {
      const active = pr.x === clState.xKey && pr.y === clState.yKey && pr.type === clState.type && pr.lag === clState.lag;
      return `<button type="button" class="cl-preset-btn${active ? ' active' : ''}" data-cl-preset="${idx}">${esc(pr.label)}</button>`;
    }).join('');
    presetsEl.querySelectorAll('[data-cl-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pr = CL_PRESETS[Number(btn.dataset.clPreset)];
        if (!pr) return;
        clState.xKey = pr.x;
        clState.yKey = pr.y;
        clState.type = pr.type;
        clState.lag = pr.lag;
        renderChartLab();
      });
    });
  }

  // Build date list & weight lookup
  const wtByDate = {};
  for (const w of (store.state.weightLogs || [])) {
    if (w.date && Number.isFinite(Number(w.weight)) && Number(w.weight) > 0) wtByDate[w.date] = Number(w.weight);
  }
  const todayKey = getLogicalTodayKey();
  const allDateKeys = new Set([
    ...Object.keys(store.state.days || {}),
    ...Object.keys(wtByDate)
  ]);
  const sortedAll = [...allDateKeys].filter(dk => dk <= todayKey).sort();
  let dateList = [];
  if (clState.range === 'all') {
    dateList = sortedAll;
  } else {
    const daysN = Number(clState.range) || 30;
    for (let i = daysN - 1; i >= 0; i--) dateList.push(shiftDateKey(todayKey, -i));
  }

  const mX = CL_METRIC_MAP[clState.xKey] || CL_METRICS[0];
  const mY = CL_METRIC_MAP[clState.yKey] || CL_METRICS[1];

  const pairs = [];
  const series = [];
  for (const dk of dateList) {
    const yDate = clState.lag === 1 ? shiftDateKey(dk, 1) : dk;
    const vx = getDailyMetricValue(dk, mX.key, wtByDate);
    const vy = yDate <= todayKey ? getDailyMetricValue(yDate, mY.key, wtByDate) : null;
    const lbl = parseDateKey(dk).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    series.push({ dk, yDate, lbl, x: vx, y: vy });
    if (vx !== null && vy !== null) pairs.push({ dk, yDate, lbl, x: vx, y: vy });
  }

  const stats = computeCorrelationStats(pairs);
  if (corrPill) {
    corrPill.textContent = stats.r !== null ? `r = ${stats.r >= 0 ? '+' : ''}${stats.r.toFixed(2)} · ${stats.n}d` : `${stats.n}d paired`;
  }

  // Compute median split summary for plain-English insight
  let splitSummary = '';
  let loAvgY = null, hiAvgY = null, medX = null, loN = 0, hiN = 0;
  if (pairs.length >= 4) {
    const sortedX = [...pairs].sort((a, b) => a.x - b.x);
    const mid = Math.floor(sortedX.length / 2);
    medX = sortedX[mid].x;
    const lo = sortedX.slice(0, mid);
    const hi = sortedX.slice(mid);
    loN = lo.length;
    hiN = hi.length;
    loAvgY = lo.reduce((a, p) => a + p.y, 0) / loN;
    hiAvgY = hi.reduce((a, p) => a + p.y, 0) / hiN;
    const diff = hiAvgY - loAvgY;
    splitSummary = `On higher-${mX.label.split(' (')[0]} days (≥${mX.short(medX)}), ${mY.label.split(' (')[0]} averaged <strong>${mY.fmt(hiAvgY)}</strong> vs. <strong>${mY.fmt(loAvgY)}</strong> (${diff >= 0 ? '+' : ''}${fmtVal(diff, 1)}).`;
  }

  if (insightEl) {
    const lagTag = clState.lag === 1 ? ' (Next-Morning Y)' : '';
    insightEl.innerHTML = pairs.length < 2
      ? `<span>Need at least <strong>2 paired days</strong> with both ${esc(mX.label)} and ${esc(mY.label)}${lagTag}. Try switching range to <strong>90D</strong> or <strong>All</strong>, or pick another metric pair.</span>`
      : `<span><strong>${esc(stats.strength)}</strong> (r = ${stats.r >= 0 ? '+' : ''}${stats.r.toFixed(2)}, n = ${stats.n}d${lagTag}). ${splitSummary}</span>`;
  }

  const W = 560, H = 220;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

  if ((clState.type === 'scatter' || clState.type === 'split') && pairs.length < 2) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--chart-axis)" font-size="12.5">Not enough paired days yet (${pairs.length}/2 needed) — widen range or pick another pair</text>`;
    return;
  }

  if (clState.type === 'scatter') {
    const padL = 48, padR = 18, padT = 18, padB = 34;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const xs = pairs.map(p => p.x), ys = pairs.map(p => p.y);
    let minX = Math.min(...xs), maxX = Math.max(...xs);
    let minY = Math.min(...ys), maxY = Math.max(...ys);
    if (minX === maxX) { minX -= 1; maxX += 1; }
    if (minY === maxY) { minY -= 1; maxY += 1; }
    const padXSpan = (maxX - minX) * 0.08;
    const padYSpan = (maxY - minY) * 0.12;
    minX -= padXSpan; maxX += padXSpan; minY -= padYSpan; maxY += padYSpan;

    const xOf = v => padL + ((v - minX) / (maxX - minX)) * plotW;
    const yOf = v => padT + plotH - ((v - minY) / (maxY - minY)) * plotH;

    let html = '';
    for (const f of [0, 0.5, 1]) {
      const y = padT + plotH * (1 - f);
      const yv = minY + (maxY - minY) * f;
      html += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.13)" stroke-width="1"/>`;
      html += `<text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--chart-axis)" font-size="9.5">${esc(mY.short(yv))}</text>`;
      const x = padL + plotW * f;
      const xv = minX + (maxX - minX) * f;
      html += `<text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="var(--chart-axis)" font-size="9.5">${esc(mX.short(xv))}</text>`;
    }
    html += `<text x="${padL + plotW / 2}" y="${H - 1}" text-anchor="middle" fill="var(--text-muted)" font-size="9.5" font-weight="700">${esc(mX.label)}</text>`;

    // OLS trendline
    if (stats.r !== null) {
      const lx1 = Math.min(...xs), lx2 = Math.max(...xs);
      const ly1 = stats.slope * lx1 + stats.intercept;
      const ly2 = stats.slope * lx2 + stats.intercept;
      const lineCol = stats.r >= 0.25 ? '#10b981' : (stats.r <= -0.25 ? '#f43f5e' : '#38bdf8');
      html += `<line x1="${xOf(lx1).toFixed(1)}" y1="${yOf(ly1).toFixed(1)}" x2="${xOf(lx2).toFixed(1)}" y2="${yOf(ly2).toFixed(1)}" stroke="${lineCol}" stroke-width="2" stroke-dasharray="5 4" opacity="0.85"/>`;
    }

    pairs.forEach((p, idx) => {
      html += `<circle data-cl-pt="${idx}" cx="${xOf(p.x).toFixed(1)}" cy="${yOf(p.y).toFixed(1)}" r="5" fill="#38bdf8" fill-opacity="0.85" stroke="#0c1322" stroke-width="1.5" style="cursor:pointer;"/>`;
    });
    svg.innerHTML = html;

    svg.querySelectorAll('[data-cl-pt]').forEach(el => {
      const show = () => {
        const p = pairs[Number(el.dataset.clPt)];
        if (!p || !tip) return;
        const dateTitle = clState.lag === 1 ? `${p.lbl} → Next AM` : p.lbl;
        tip.innerHTML = `<strong>${esc(dateTitle)}</strong><br/>${esc(mX.label.split(' (')[0])}: ${esc(mX.fmt(p.x))}<br/>${esc(mY.label.split(' (')[0])}: ${esc(mY.fmt(p.y))}`;
        tip.classList.add('show');
        const r = el.getBoundingClientRect(), sr = shell.getBoundingClientRect();
        tip.style.left = `${Math.min(Math.max(70, r.left - sr.left), sr.width - 70)}px`;
        tip.style.top = `${Math.max(8, r.top - sr.top - 12)}px`;
      };
      el.addEventListener('mouseenter', show);
      el.addEventListener('click', show);
      el.addEventListener('mouseleave', () => tip && tip.classList.remove('show'));
    });
    return;
  }

  if (clState.type === 'split') {
    if (pairs.length < 4) {
      svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--chart-axis)" font-size="12.5">High vs. Low split needs ≥4 paired days (currently ${pairs.length})</text>`;
      return;
    }
    const padL = 56, padR = 30, padT = 26, padB = 42;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const minY = Math.min(0, loAvgY, hiAvgY);
    const maxY = Math.max(loAvgY, hiAvgY, 1) * 1.22;
    const yOf = v => padT + plotH - ((v - minY) / Math.max(0.001, maxY - minY)) * plotH;
    const barW = 96;
    const x1 = padL + plotW * 0.28 - barW / 2;
    const x2 = padL + plotW * 0.72 - barW / 2;
    const y1 = yOf(loAvgY), y2 = yOf(hiAvgY);
    const base = padT + plotH;

    let html = '';
    for (const f of [0, 0.5, 1]) {
      const y = padT + plotH * (1 - f);
      const yv = minY + (maxY - minY) * f;
      html += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.13)" stroke-width="1"/>`;
      html += `<text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--chart-axis)" font-size="9.5">${esc(mY.short(yv))}</text>`;
    }
    html += `<rect x="${x1.toFixed(1)}" y="${y1.toFixed(1)}" width="${barW}" height="${Math.max(4, base - y1).toFixed(1)}" rx="7" fill="#38bdf8" fill-opacity="0.85"/>`;
    html += `<rect x="${x2.toFixed(1)}" y="${y2.toFixed(1)}" width="${barW}" height="${Math.max(4, base - y2).toFixed(1)}" rx="7" fill="#10b981" fill-opacity="0.9"/>`;
    html += `<text x="${(x1 + barW / 2).toFixed(1)}" y="${(y1 - 7).toFixed(1)}" text-anchor="middle" fill="var(--text)" font-size="11.5" font-weight="800">${esc(mY.fmt(loAvgY))}</text>`;
    html += `<text x="${(x2 + barW / 2).toFixed(1)}" y="${(y2 - 7).toFixed(1)}" text-anchor="middle" fill="var(--text)" font-size="11.5" font-weight="800">${esc(mY.fmt(hiAvgY))}</text>`;
    html += `<text x="${(x1 + barW / 2).toFixed(1)}" y="${H - 22}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5" font-weight="700">Lower ${esc(mX.label.split(' (')[0])}</text>`;
    html += `<text x="${(x1 + barW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="var(--chart-axis)" font-size="9.5">&lt; ${esc(mX.short(medX))} (${loN}d)</text>`;
    html += `<text x="${(x2 + barW / 2).toFixed(1)}" y="${H - 22}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5" font-weight="700">Higher ${esc(mX.label.split(' (')[0])}</text>`;
    html += `<text x="${(x2 + barW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="var(--chart-axis)" font-size="9.5">≥ ${esc(mX.short(medX))} (${hiN}d)</text>`;
    svg.innerHTML = html;
    return;
  }

  // Dual-Axis Time Series Overlay
  const validSeries = series.filter(s => s.x !== null || s.y !== null);
  if (validSeries.length < 2) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--chart-axis)" font-size="12.5">Need ≥2 days of data in this range to plot Dual Line</text>`;
    return;
  }
  const padL = 46, padR = 46, padT = 22, padB = 28;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const xVals = validSeries.map(s => s.x).filter(v => v !== null);
  const yVals = validSeries.map(s => s.y).filter(v => v !== null);
  let minX = xVals.length ? Math.min(...xVals) : 0, maxX = xVals.length ? Math.max(...xVals) : 1;
  let minY = yVals.length ? Math.min(...yVals) : 0, maxY = yVals.length ? Math.max(...yVals) : 1;
  if (minX === maxX) { minX -= 1; maxX += 1; }
  if (minY === maxY) { minY -= 1; maxY += 1; }

  const pxOf = idx => padL + (idx / Math.max(1, validSeries.length - 1)) * plotW;
  const pyX = v => padT + plotH - ((v - minX) / (maxX - minX)) * plotH;
  const pyY = v => padT + plotH - ((v - minY) / (maxY - minY)) * plotH;

  let html = '';
  for (const f of [0, 0.5, 1]) {
    const y = padT + plotH * (1 - f);
    html += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.13)" stroke-width="1"/>`;
    if (xVals.length) html += `<text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#38bdf8" font-size="9">${esc(mX.short(minX + (maxX - minX) * f))}</text>`;
    if (yVals.length) html += `<text x="${W - padR + 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="start" fill="#f59e0b" font-size="9">${esc(mY.short(minY + (maxY - minY) * f))}</text>`;
  }

  // Legend at top
  html += `<circle cx="${padL + 6}" cy="10" r="3.5" fill="#38bdf8"/><text x="${padL + 14}" y="13" fill="var(--txt-sky)" font-size="9.5" font-weight="700">${esc(mX.label.split(' (')[0])}</text>`;
  html += `<circle cx="${W - padR - 92}" cy="10" r="3.5" fill="#f59e0b"/><text x="${W - padR - 84}" y="13" fill="var(--txt-amber)" font-size="9.5" font-weight="700">${esc(mY.label.split(' (')[0])}</text>`;

  const buildPath = (prop, yFn) => {
    let d = '';
    validSeries.forEach((s, idx) => {
      if (s[prop] === null) return;
      d += (d === '' || validSeries[idx - 1]?.[prop] === null ? 'M' : 'L') + `${pxOf(idx).toFixed(1)},${yFn(s[prop]).toFixed(1)} `;
    });
    return d;
  };
  const dX = buildPath('x', pyX);
  const dY = buildPath('y', pyY);
  if (dX) html += `<path d="${dX}" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (dY) html += `<path d="${dY}" fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;

  const lblStep = Math.max(1, Math.ceil(validSeries.length / 6));
  validSeries.forEach((s, idx) => {
    const cx = pxOf(idx);
    if (s.x !== null) html += `<circle data-cl-day="${idx}" cx="${cx.toFixed(1)}" cy="${pyX(s.x).toFixed(1)}" r="3.2" fill="#38bdf8" style="cursor:pointer;"/>`;
    if (s.y !== null) html += `<circle data-cl-day="${idx}" cx="${cx.toFixed(1)}" cy="${pyY(s.y).toFixed(1)}" r="3.2" fill="#f59e0b" style="cursor:pointer;"/>`;
    if (idx % lblStep === 0 || idx === validSeries.length - 1) {
      html += `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="var(--chart-axis)" font-size="9">${esc(s.lbl)}</text>`;
    }
  });
  svg.innerHTML = html;

  svg.querySelectorAll('[data-cl-day]').forEach(el => {
    const show = () => {
      const s = validSeries[Number(el.dataset.clDay)];
      if (!s || !tip) return;
      tip.innerHTML = `<strong>${esc(s.lbl)}</strong><br/>${esc(mX.label.split(' (')[0])}: ${s.x !== null ? esc(mX.fmt(s.x)) : '—'}<br/>${esc(mY.label.split(' (')[0])}: ${s.y !== null ? esc(mY.fmt(s.y)) : '—'}`;
      tip.classList.add('show');
      const r = el.getBoundingClientRect(), sr = shell.getBoundingClientRect();
      tip.style.left = `${Math.min(Math.max(70, r.left - sr.left), sr.width - 70)}px`;
      tip.style.top = `${Math.max(8, r.top - sr.top - 12)}px`;
    };
    el.addEventListener('mouseenter', show);
    el.addEventListener('click', show);
    el.addEventListener('mouseleave', () => tip && tip.classList.remove('show'));
  });
}
