import {
  store, shiftDateKey, fmtVal, esc, renderIcon, hasDayLogs,
  calcDayNutrients, calcFoodNutrients, calcAdaptiveTdee,
  calcMifflin, calcNavyBodyComp, getDayGarmin,
  calcGarminCalibration, calcGarminStats, fmtLateCutoffLabel
} from './store.js';

export function renderAnalysisTab() {
  const todayTot = calcDayNutrients(store.currentDate);
  const todayHas = hasDayLogs(store.currentDate);

  let d14Count = 0, na14 = 0, k14 = 0, carb14 = 0, fib14 = 0;
  for (let i = 0; i < 14; i++) {
    const dk = shiftDateKey(store.currentDate, -i);
    if (!hasDayLogs(dk)) continue;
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
          <span style="color:#6ee7b7;">Potassium ${Math.round(useK).toLocaleString()} mg (${kShare}%)</span>
          <span style="color:#fda4af;">Sodium ${Math.round(useNa).toLocaleString()} mg (${100 - kShare}%)</span>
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
      ...passFoods.slice(0, 2).map(x => `<div class="an-food-row"><span>${renderIcon(x.f.icon || '🍽️', 16)} ${esc(x.f.name)}</span><span class="num" style="color:#6ee7b7;font-weight:750;">${x.ratio.toFixed(1)}:1 ✓</span></div>`),
      ...worstFoods.slice(0, 2).map(x => `<div class="an-food-row"><span>${renderIcon(x.f.icon || '🍽️', 16)} ${esc(x.f.name)}</span><span class="num" style="color:#fcd34d;font-weight:750;">${Number.isFinite(x.ratio) ? x.ratio.toFixed(1) + ':1' : 'No fiber'}</span></div>`)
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
        <strong>Katch-McArdle Lean-Mass TDEE:</strong> ${navy.katchTdee ? `<strong class="num" style="color:#6ee7b7;">${navy.katchTdee.toLocaleString()} kcal</strong> (BMR ${navy.katchBmr.toLocaleString()} kcal)` : 'Add weight to compute'}${tdeeDiff !== null ? ` — ${tdeeDiff >= 0 ? '+' : ''}${tdeeDiff} kcal vs. Mifflin-St Jeor` : ''}.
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
        <div class="stat-tile"><div class="stat-label">Week Intensity Min</div><div class="stat-val num" style="color:${gs.wkEqMins >= 150 ? '#6ee7b7' : 'var(--text)'};">${gs.wkEqMins} / 150</div><div class="num" style="font-size:10.5px;color:var(--text-dim);">${gs.wkMod}m mod · ${gs.wkVig}m vig (2×)</div></div>
      </div>
      <div class="an-int-bar"><div class="an-int-fill" style="width:${intPct}%;"></div></div>
      <div class="an-badge-box" style="margin-top:8px;">${neatNote}</div>
    `;
  }
}
