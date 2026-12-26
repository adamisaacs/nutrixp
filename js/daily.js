import {
  NUTRIENTS, NUTRIENT_MAP, SCORED_NUTRIENTS
} from './constants.js';
import {
  store, saveState, defaultTargets, fmtVal, esc, normalizeQty,
  hasDayLogs, getDayEntries, calcDayNutrients, getEntryNutrients,
  calcFoodNutrients, getNutrientDenom, getEffectiveTarget, getCalorieScaleFactor, countBioGoalsMet,
  evaluateStatus, getDayGarmin, calcGarminCalibration, syncGarminData, toast
} from './store.js';

document.getElementById('xpSearchInput').addEventListener('input', () => {
  if (store.activeTab === 'xp') renderXpTab(calcDayNutrients(store.currentDate));
});
document.getElementById('xpCompactToggle').addEventListener('click', () => {
  store.state.ui.xpCompact = !store.state.ui.xpCompact;
  saveState();
  renderXpTab(calcDayNutrients(store.currentDate));
});

function renderXpGroup(containerId, hdrId, list, totals, compact, hasLogs) {
  const hdr = document.getElementById(hdrId);
  const el = document.getElementById(containerId);
  hdr.classList.toggle('hidden', list.length === 0);
  hdr.classList.toggle('compact-hdr', compact);
  el.classList.toggle('hidden', list.length === 0);
  el.classList.toggle('compact-grid', compact);
  const countSpan = hdr.querySelector('.count-pill');
  if (countSpan) countSpan.textContent = String(list.length);

  el.innerHTML = list.map(nu => {
    const val = totals[nu.key] || 0;
    const t = getEffectiveTarget(nu.key);
    const st = evaluateStatus(val, t, !!nu.isLimit, hasLogs);
    const denom = getNutrientDenom(nu, t);

    const rawPct = denom > 0 ? Math.round((val / denom) * 100) : 0;
    const fillPct = Math.min(100, Math.max(0, (val / denom) * 100));

    const leftText = nu.isLimit
      ? `${fmtVal(val, nu.dec)}/${fmtVal(denom, nu.dec)}${nu.unit}`
      : `${fmtVal(val, nu.dec)}/${fmtVal(t.target ?? 0, nu.dec)}${nu.unit}`;

    const isRevHit = store.activeDailyReveal.hit.has(nu.key);
    const isRevOver = store.activeDailyReveal.over.has(nu.key);
    const revCls = isRevOver ? ' reveal-over' : isRevHit ? ' reveal-hit' : '';
    const revTag = isRevOver
      ? '<span class="reveal-tag over">⚠ OVER</span>'
      : isRevHit
        ? '<span class="reveal-tag hit">✨ HIT!</span>'
        : '';

    const isRedOver = st.cardCls === 'store.state-over';
    const overAttr = isRedOver ? ` data-over-nutr="${nu.key}" role="button" tabindex="0"` : '';
    const overCls = isRedOver ? ' over-clickable' : '';
    const whyPill = isRedOver ? '<span class="over-why-pill">Why?</span>' : '';

    if (compact) {
      const pctLabel = st.over && (nu.isLimit || (t.max && val > t.max)) ? `>${rawPct}%` : `${rawPct}%`;
      return `
        <div class="dbar-compact-row ${st.cardCls}${revCls}${overCls}"${overAttr} title="${nu.label}: ${leftText} (${st.label})${isRedOver ? ' — tap to see top culprits' : ''}">
          <div class="dc-left">
            ${st.met ? '<span class="dc-check">✓</span>' : '<span class="dc-dot"></span>'}
            <span class="dc-name">${nu.label}</span>${revTag}${whyPill}
          </div>
          <div class="dc-right num">
            <span class="dc-val">${leftText}</span>
            <span class="dc-pct ${st.txtCls}">${pctLabel}</span>
          </div>
        </div>
      `;
    }

    const fullLeft = nu.isLimit
      ? `${fmtVal(val, nu.dec)} / ${fmtVal(denom, nu.dec)} ${nu.unit}`
      : `${fmtVal(val, nu.dec)} / ${fmtVal(t.target ?? 0, nu.dec)} ${nu.unit}`;

    const rightText = st.over && (nu.isLimit || (t.max && val > t.max))
      ? `OVER · ${rawPct}%`
      : `${rawPct}% ${nu.isLimit ? 'of max' : 'DV'}`;

    let guidance = '';
    if (nu.isLimit && t.max !== null && t.max !== undefined) {
      guidance = `Stay below ${fmtVal(t.max, nu.dec)} ${nu.unit}`;
    } else if (t.max !== null && t.max !== undefined) {
      guidance = `Target: ${fmtVal(t.target ?? 0, nu.dec)} ${nu.unit} · Don't go above ${fmtVal(t.max, nu.dec)} ${nu.unit}`;
    } else {
      guidance = `Target: ${fmtVal(t.target ?? 0, nu.dec)} ${nu.unit}`;
    }

    return `
      <div class="dbar-card ${st.cardCls}${revCls}${overCls}"${overAttr}>
        <div class="dbar-title-row">
          <span class="dbar-title">
            ${st.met ? '<span class="xp-check">✓</span>' : ''}
            ${nu.label}${revTag}${whyPill}
          </span>
        </div>
        <div class="dbar-track ${st.trackCls}">
          <div class="dbar-fill ${st.fillCls}" style="width:${fillPct}%;"></div>
          <div class="dbar-labels num">
            <span>${fullLeft}</span>
            <span>${rightText}</span>
          </div>
        </div>
        <div class="dbar-meta num">
          <span>${guidance}</span>
          <span class="${st.txtCls}">${st.label}</span>
        </div>
      </div>
    `;
  }).join('');
}

/* Over-Limit Culprit Modal */
export const culpritBackdrop = document.getElementById('culpritModalBackdrop');
export function closeCulpritModal() { culpritBackdrop.classList.remove('open'); }
document.getElementById('closeCulpritBtn').addEventListener('click', closeCulpritModal);
document.getElementById('okCulpritBtn').addEventListener('click', closeCulpritModal);
culpritBackdrop.addEventListener('click', ev => { if (ev.target === culpritBackdrop) closeCulpritModal(); });

function openCulpritModal(nutrKey) {
  const nu = NUTRIENT_MAP[nutrKey];
  if (!nu) return;
  const entries = getDayEntries(store.currentDate);
  const totals = calcDayNutrients(store.currentDate);
  const totalVal = totals[nutrKey] || 0;
  const t = getEffectiveTarget(nutrKey);
  const maxVal = t.max || t.target || 0;
  const overBy = Math.max(0, totalVal - maxVal);

  document.getElementById('culpritModalTitle').textContent = `Why ${nu.label} Is Over`;
  document.getElementById('culpritModalSub').textContent = `${fmtVal(totalVal, nu.dec)} / ${fmtVal(maxVal, nu.dec)} ${nu.unit} (+${fmtVal(overBy, nu.dec)} ${nu.unit} over max)`;

  const byFood = {};
  for (const e of entries) {
    const qty = normalizeQty(e.qty) || 1;
    const fn = getEntryNutrients(e);
    const amt = (Number(fn[nutrKey]) || 0) * qty;
    if (amt <= 0) continue;
    const name = e.snapshot?.name || (store.state.foods.find(f => f.id === e.foodId)?.name) || 'Logged Item';
    const icon = e.snapshot?.icon || (store.state.foods.find(f => f.id === e.foodId)?.icon) || '🍽️';
    const key = `${icon}|${name}`;
    if (!byFood[key]) byFood[key] = { name, icon, amt: 0, qty: 0 };
    byFood[key].amt += amt;
    byFood[key].qty = normalizeQty(byFood[key].qty + qty);
  }
  const top3 = Object.values(byFood).sort((a, b) => b.amt - a.amt).slice(0, 3);
  const listEl = document.getElementById('culpritList');
  if (top3.length === 0) {
    listEl.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted);padding:8px 0;">No logged foods contributed to this nutrient today.</div>';
  } else {
    listEl.innerHTML = top3.map((c, idx) => {
      const share = totalVal > 0 ? Math.round((c.amt / totalVal) * 100) : 0;
      return `
        <div class="culprit-row">
          <div class="culprit-top">
            <div style="display:flex;align-items:center;gap:8px;min-width:0;">
              <span style="font-size:12px;font-weight:800;color:#fda4af;">#${idx + 1}</span>
              <span style="font-size:18px;">${esc(c.icon)}</span>
              <div style="min-width:0;">
                <div style="font-size:13px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(c.name)}</div>
                <div class="num" style="font-size:11px;color:var(--text-dim);">×${fmtVal(c.qty, 2)} serving${c.qty === 1 ? '' : 's'}</div>
              </div>
            </div>
            <div class="num" style="text-align:right;flex-shrink:0;">
              <div style="font-size:13px;font-weight:800;color:#fda4af;">+${fmtVal(c.amt, nu.dec)} ${nu.unit}</div>
              <div style="font-size:10.5px;color:var(--text-muted);">${share}% of today</div>
            </div>
          </div>
          <div class="culprit-bar-track"><div class="culprit-bar-fill" style="width:${Math.min(100, share)}%;"></div></div>
        </div>
      `;
    }).join('');
  }
  culpritBackdrop.classList.add('open');
}

/* Dynamic Gap-Filling Recommendations on Daily */
function renderDailyRecommendations(totals, hasLogs, bioMet) {
  const card = document.getElementById('dailyRecCard');
  const listEl = document.getElementById('dailyRecList');
  if (!card || !listEl) return;

  const calTarget = (store.state.targets.calories && store.state.targets.calories.target) ? Number(store.state.targets.calories.target) : 2500;
  const calPct = calTarget > 0 ? (totals.calories || 0) / calTarget : 0;

  // Collect unmet scored target nutrients
  const unmet = [];
  for (const nu of SCORED_NUTRIENTS) {
    if (nu.isLimit) continue;
    const t = getEffectiveTarget(nu.key);
    const st = evaluateStatus(totals[nu.key] || 0, t, false, hasLogs);
    if (!st.met && t.target > 0) {
      unmet.push({ nu, gap: Math.max(0, t.target - (totals[nu.key] || 0)), target: t.target });
    }
  }

  // Hide when most goals are mostly met or no saved foods exist
  if (
    store.state.foods.length === 0 ||
    bioMet >= SCORED_NUTRIENTS.length - 1 ||
    (unmet.length <= 1 && calPct >= 0.85) ||
    unmet.length === 0
  ) {
    card.classList.add('hidden');
    return;
  }

  const PRIORITY_W = { protein: 1.45, calories: 1.35, fiber: 1.25, potassium: 1.15, vitD: 1.1, iron: 1.1, calcium: 1.1 };
  const scored = [];
  for (const f of store.state.foods) {
    const fn = calcFoodNutrients(f);
    // Safety check: must not push any max-limited nutrient over its max, nor blow calories > 115%
    let safe = true;
    for (const nu of NUTRIENTS) {
      const t = getEffectiveTarget(nu.key);
      const add = Number(fn[nu.key]) || 0;
      if (add <= 0) continue;
      if (t.max !== null && t.max !== undefined && t.max > 0) {
        if ((totals[nu.key] || 0) + add > t.max) { safe = false; break; }
      }
    }
    if (!safe) continue;
    if (calTarget > 0 && (totals.calories || 0) + (fn.calories || 0) > calTarget * 1.15) continue;

    let score = 0;
    const contributions = [];
    for (const u of unmet) {
      const add = Number(fn[u.nu.key]) || 0;
      if (add <= 0) continue;
      const filled = Math.min(u.gap, add);
      const frac = filled / u.target;
      const w = PRIORITY_W[u.nu.key] || 0.9;
      score += frac * w;
      if (frac >= 0.08) {
        contributions.push({ label: u.nu.label.replace('Dietary ', '').replace('Total ', ''), add, unit: u.nu.unit, dec: u.nu.dec, frac });
      }
    }
    if (score >= 0.14 && contributions.length > 0) {
      contributions.sort((a, b) => b.frac - a.frac);
      scored.push({ food: f, cals: fn.calories || 0, score, topFills: contributions.slice(0, 2) });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const picks = scored.slice(0, 3);
  if (picks.length === 0) {
    card.classList.add('hidden');
    return;
  }

  card.classList.remove('hidden');
  listEl.innerHTML = picks.map(p => {
    const fillTxt = p.topFills.map(x => `+${fmtVal(x.add, x.dec)}${x.unit} ${x.label}`).join(' · ');
    return `
      <div class="rec-item">
        <div class="rec-item-left">
          <div class="rec-emoji">${esc(p.food.icon || '🍽️')}</div>
          <div style="min-width:0;">
            <div class="rec-name">${esc(p.food.name)} <span class="num" style="font-size:10.5px;font-weight:600;color:var(--text-dim);">(${fmtVal(p.cals, 0)} kcal)</span></div>
            <div class="rec-fills num">${fillTxt}</div>
          </div>
        </div>
        <button type="button" class="rec-log-btn" data-rec-log="${p.food.id}">+ Log</button>
      </div>
    `;
  }).join('');
  listEl.querySelectorAll('[data-rec-log]').forEach(btn => {
    btn.addEventListener('click', () => store.logFood(btn.dataset.recLog));
  });
}


const GARMIN_TIPS = {
  burn: '<strong>Daily Burn (Watch):</strong> Total calories = resting BMR + active movement from 24/7 heart rate (even unlogged bike hops). Watch burn alone can be off 15–30%, so NutriXP calibrates it against your real 42-day weight-tracked TDEE.',
  steps: '<strong>Steps (NEAT):</strong> Measures your on-foot daily movement (walking at work, errands). Cycling undercounts steps, so this tracks whether your everyday walking quietly drops during a cut or tired week.',
  hrv: '<strong>Overnight HRV (ms):</strong> Heart Rate Variability measures how recovered your nervous system is overnight. Higher = more recovered; dipping below your personal balanced range flags fatigue, stress, or late-night eating.',
  rhr: '<strong>Resting Heart Rate (bpm):</strong> Your baseline overnight heart rate. A steady jump of +3–5 bpm above your normal average alongside low HRV is an early sign of recovery debt, under-fueling, or fighting off illness.',
  intensity: '<strong>Intensity Minutes:</strong> Passive cardio minutes your watch awards whenever your heart rate stays elevated (vigorous minutes count 2×). Tracks your progress toward the 150 min/week WHO cardiovascular benchmark without logging workouts.'
};

function renderDailyGarminStrip() {
  const strip = document.getElementById('dailyGarminStrip');
  if (!strip) return;
  const g = getDayGarmin(store.currentDate);
  const hasUrl = !!(store.state?.settings?.garminWorkerUrl);
  if (!g && !hasUrl) {
    strip.classList.add('hidden');
    return;
  }
  strip.classList.remove('hidden');

  const prevDetails = strip.querySelector('details');
  const wasOpen = prevDetails ? prevDetails.open : false;

  if (!g) {
    strip.innerHTML = `
      <details class="garmin-daily-details"${wasOpen ? ' open' : ''}>
        <summary class="garmin-daily-summary">
          <span class="garmin-daily-left">
            <svg class="garmin-daily-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            <span>⌚ Garmin Watch</span>
          </span>
          <span class="garmin-daily-preview">No data for this date</span>
        </summary>
        <div class="garmin-daily-body">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;">
            <span style="font-size:12px;color:var(--text-muted);">Tap Sync to pull watch data for this date.</span>
            <button type="button" class="btn btn-primary" id="dailyGarminQuickSyncBtn" style="height:30px;font-size:11.5px;padding:0 12px;">⌚ Sync Garmin</button>
          </div>
        </div>
      </details>
    `;
    const btn = document.getElementById('dailyGarminQuickSyncBtn');
    if (btn) btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = 'Syncing...';
      try { const r = await syncGarminData(); toast(`Synced ${r.merged} day${r.merged === 1 ? '' : 's'} from Garmin`); }
      catch (e) { toast(e.message || 'Garmin sync failed'); }
      finally { btn.disabled = false; }
    });
    return;
  }

  const cal = calcGarminCalibration();
  const previewParts = [];
  if (Number.isFinite(g.totalCals)) previewParts.push(`${fmtVal(g.totalCals, 0)} kcal`);
  if (Number.isFinite(g.steps)) previewParts.push(`${fmtVal(g.steps, 0)} steps`);
  if (Number.isFinite(g.hrvAvg)) previewParts.push(`HRV ${g.hrvAvg}`);

  const boxes = [];
  if (Number.isFinite(g.totalCals)) {
    const subParts = [];
    if (Number.isFinite(g.activeCals)) subParts.push(`${fmtVal(g.activeCals, 0)} active`);
    if (cal.ready) subParts.push(`Calibrated: ${fmtVal(g.totalCals + cal.personalOffset, 0)}`);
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

  strip.innerHTML = `
    <details class="garmin-daily-details"${wasOpen ? ' open' : ''}>
      <summary class="garmin-daily-summary">
        <span class="garmin-daily-left">
          <svg class="garmin-daily-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          <span>⌚ Garmin Watch</span>
        </span>
        <span class="garmin-daily-preview num">${previewParts.join(' · ')}</span>
      </summary>
      <div class="garmin-daily-body">
        <div class="garmin-stat-grid">${boxes.join('')}</div>
        <div class="garmin-tip-banner hidden" id="garminDailyTipBanner"></div>
      </div>
    </details>
  `;

  let activeTip = null;
  const banner = document.getElementById('garminDailyTipBanner');
  strip.querySelectorAll('[data-garmin-tip]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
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
export function renderXpTab(totals) {
  const hasLogs = hasDayLogs(store.currentDate);
  const bioMet = countBioGoalsMet(totals, hasLogs);
  const totalScored = SCORED_NUTRIENTS.length;
  const bioPct = totalScored > 0 ? Math.round((bioMet / totalScored) * 100) : 0;
  document.getElementById('bioScoreText').textContent = `${bioMet} / ${totalScored} Daily Goals Met`;
  document.getElementById('bioScoreFill').style.width = `${bioPct}%`;
  document.getElementById('bioScoreCard').classList.toggle('complete', bioMet === totalScored && totalScored > 0);
  const scaleBadge = document.getElementById('dailyScaleBadge');
  if (scaleBadge) {
    const sf = getCalorieScaleFactor();
    const calT = Number(store.state.targets?.calories?.target) || 2000;
    scaleBadge.textContent = store.state.ui?.autoScaleTargets === false
      ? '(Custom Fixed Targets)'
      : `(Scaled ${sf.toFixed(2)}× for ${Math.round(calT).toLocaleString()} kcal)`;
  }

  renderDailyGarminStrip();
  renderDailyRecommendations(totals, hasLogs, bioMet);

  const q = (document.getElementById('xpSearchInput').value || '').trim().toLowerCase();
  const compact = !!store.state.ui.xpCompact;
  document.getElementById('xpCompactToggle').textContent = compact ? 'Expanded View' : 'Compact View';
  const match = n => !q || n.label.toLowerCase().includes(q) || n.key.toLowerCase().includes(q);

  renderXpGroup('macrosXpList',     'hdr-macro',      NUTRIENTS.filter(n => n.group === 'macro' && match(n)), totals, compact, hasLogs);
  renderXpGroup('coreMicrosXpList', 'hdr-core-micro', NUTRIENTS.filter(n => n.group === 'micro' && match(n)), totals, compact, hasLogs);

  document.querySelectorAll('#tab-xp [data-over-nutr]').forEach(el => {
    el.addEventListener('click', () => openCulpritModal(el.dataset.overNutr));
    el.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openCulpritModal(el.dataset.overNutr); } });
  });
}

/* ==================== TARGETS MODAL ==================== */
export const targetsBackdrop = document.getElementById('targetsModalBackdrop');
function renderTargetsRows() {
  const autoScale = store.state.ui?.autoScaleTargets !== false;
  const sf = getCalorieScaleFactor();
  const calT = Number(store.state.targets?.calories?.target) || 2000;
  const chk = document.getElementById('autoScaleTargetsChk');
  const note = document.getElementById('autoScaleTargetsNote');
  if (chk) chk.checked = autoScale;
  if (note) {
    note.innerHTML = autoScale
      ? `Auto-scaling all nutrients by <strong>${sf.toFixed(2)}×</strong> (${Math.round(calT).toLocaleString()} kcal ÷ 2,000 kcal FDA baseline)`
      : 'Auto-scaling off — editing raw fixed targets directly';
  }
  document.getElementById('targetsRowsContainer').innerHTML = NUTRIENTS.map(nu => {
    const t = getEffectiveTarget(nu.key);
    const v = x => (x === null || x === undefined) ? '' : x;
    const tag = nu.scored ? '' : ' <span style="font-size:10px;color:var(--text-dim);font-weight:500;">(optional)</span>';
    return `<div class="target-row"><span style="font-weight:650;">${nu.label} <span style="color:var(--text-dim);font-weight:400;">(${nu.unit})</span>${tag}</span><input type="number" step="any" min="0" data-tk="${nu.key}" data-tf="min" value="${v(t.min)}" placeholder="—" /><input type="number" step="any" min="0" data-tk="${nu.key}" data-tf="target" value="${v(t.target)}" placeholder="—" /><input type="number" step="any" min="0" data-tk="${nu.key}" data-tf="warn" value="${v(t.warn)}" placeholder="—" /><input type="number" step="any" min="0" data-tk="${nu.key}" data-tf="max" value="${v(t.max)}" placeholder="—" /></div>`;
  }).join('');
}
function openTargetsModal() {
  renderTargetsRows();
  targetsBackdrop.classList.add('open');
}
export function closeTargetsModal() { targetsBackdrop.classList.remove('open'); }
document.getElementById('autoScaleTargetsChk').addEventListener('change', ev => {
  store.state.ui.autoScaleTargets = !!ev.target.checked;
  saveState();
  renderTargetsRows();
  store.render(false);
});
document.getElementById('editTargetsBtn').addEventListener('click', openTargetsModal);
document.getElementById('closeTargetsBtn').addEventListener('click', closeTargetsModal);
document.getElementById('cancelTargetsBtn').addEventListener('click', closeTargetsModal);
targetsBackdrop.addEventListener('click', ev => { if (ev.target === targetsBackdrop) closeTargetsModal(); });
document.getElementById('saveTargetsBtn').addEventListener('click', () => {
  const autoScale = store.state.ui?.autoScaleTargets !== false;
  // First save calories so we know the scale factor
  const oldScale = getCalorieScaleFactor();
  document.querySelectorAll('#targetsRowsContainer input').forEach(inp => {
    const k = inp.dataset.tk, f = inp.dataset.tf;
    if (!store.state.targets[k]) store.state.targets[k] = {};
    if (inp.value === '') {
      store.state.targets[k][f] = null;
    } else {
      const entered = Math.max(0, Number(inp.value));
      // Store normalized to 2,000 kcal base when auto-scaling so future calorie updates scale cleanly
      store.state.targets[k][f] = (autoScale && k !== 'calories' && oldScale > 0)
        ? Math.round((entered / oldScale) * 100) / 100
        : entered;
    }
  });
  saveState(); closeTargetsModal(); store.render(false);
  toast(autoScale ? `Targets saved (scaled ${getCalorieScaleFactor().toFixed(2)}×)` : 'Targets updated');
});
document.getElementById('resetTargetsBtn').addEventListener('click', () => {
  store.state.targets = defaultTargets(); saveState(); openTargetsModal(); store.render(false); toast('Targets reset');
});
