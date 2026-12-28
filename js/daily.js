import {
  NUTRIENTS, NUTRIENT_MAP, NUTRIENT_INFO, SCORED_NUTRIENTS
} from './constants.js';
import {
  store, saveState, defaultTargets, fmtVal, esc, normalizeQty, renderIcon, toast
} from './store.js';
import {
  hasDayLogs, getDayEntries, calcDayNutrients, getEntryNutrients, calcFoodNutrients, getNutrientDenom, getEffectiveTarget, isCalorieScaledNutrient, calcRollingCalorieBudget, getCalorieScaleFactor, countBioGoals, countBioGoalsMet, evaluateStatus
} from './nutrition.js';

document.getElementById('xpSearchInput').addEventListener('input', () => {
  if (store.activeTab === 'xp') renderXpTab(calcDayNutrients(store.currentDate));
});
const expandedNutrientInfo = new Set();

function renderNutrientInfoBlurb(nu, t) {
  const info = NUTRIENT_INFO[nu.key];
  if (!info) return '';
  const parts = [];
  if (t.min !== null && t.min !== undefined && t.min > 0) parts.push(`Min ${fmtVal(t.min, nu.dec)}${nu.unit}`);
  if (t.target !== null && t.target !== undefined) parts.push(`${nu.isLimit ? 'Goal ≤' : 'Goal '}${fmtVal(t.target, nu.dec)}${nu.unit}`);
  if (t.warn !== null && t.warn !== undefined && t.warn > 0) parts.push(`Warn ${fmtVal(t.warn, nu.dec)}${nu.unit}`);
  if (t.max !== null && t.max !== undefined && t.max > 0) parts.push(`Max ${fmtVal(t.max, nu.dec)}${nu.unit}`);
  const rangeStr = parts.join(' · ');
  return `
    <div class="dbar-info-blurb" data-nutr-blurb="${nu.key}">
      <div class="dbar-info-role">${esc(info.role)}</div>
      ${rangeStr ? `<div class="dbar-info-range num"><strong>Your targets:</strong> ${esc(rangeStr)}</div>` : ''}
      <div class="dbar-info-grid">
        <div class="dbar-info-col low"><strong>${nu.isLimit ? 'Under limit' : 'Too low'}:</strong> ${esc(info.low)}</div>
        <div class="dbar-info-col high"><strong>${nu.isLimit ? 'Over limit' : 'Surplus / high'}:</strong> ${esc(info.high)}</div>
      </div>
    </div>
  `;
}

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

    const isRedOver = st.cardCls === 'state-over';
    const overAttr = isRedOver ? ` data-over-nutr="${nu.key}" role="button" tabindex="0"` : '';
    const overCls = isRedOver ? ' over-clickable' : '';
    const whyPill = isRedOver ? '<span class="over-why-pill">Why?</span>' : '';

    const infoOpen = expandedNutrientInfo.has(nu.key);
    const infoBtn = `<button type="button" class="xp-info-btn${infoOpen ? ' active' : ''}" data-nutr-info="${nu.key}" aria-expanded="${infoOpen}" title="About ${nu.label}" aria-label="About ${nu.label}">?</button>`;
    const infoBlurbHtml = infoOpen ? renderNutrientInfoBlurb(nu, t) : '';

    if (compact) {
      const pctLabel = st.over && (nu.isLimit || (t.max && val > t.max)) ? `>${rawPct}%` : `${rawPct}%`;
      const compactBadge = st.goalMet
        ? '<span class="dc-check dc-check-gold" title="Goal met">★</span>'
        : st.minMet
          ? '<span class="dc-check" title="Minimum met">✓</span>'
          : '<span class="dc-dot"></span>';
      return `
        <div class="dbar-compact-wrap${infoOpen ? ' info-open' : ''}">
          <div class="dbar-compact-row ${st.cardCls}${revCls}${overCls}"${overAttr} title="${nu.label}: ${leftText} (${st.label})${isRedOver ? ' — tap to see top culprits' : ''}">
            <div class="dc-left">
              ${compactBadge}
              <span class="dc-name">${nu.label}</span>${revTag}${whyPill}
            </div>
            <div class="dc-right num">
              <span class="dc-val">${leftText}</span>
              <span class="dc-pct ${st.txtCls}">${pctLabel}</span>
              ${infoBtn}
            </div>
          </div>
          ${infoBlurbHtml}
        </div>
      `;
    }

    const fullLeft = nu.isLimit
      ? `${fmtVal(val, nu.dec)} / ${fmtVal(denom, nu.dec)} ${nu.unit}`
      : `${fmtVal(val, nu.dec)} / ${fmtVal(t.target ?? 0, nu.dec)} ${nu.unit}`;

    const rightText = st.over && (nu.isLimit || (t.max && val > t.max))
      ? `OVER · ${rawPct}%`
      : `${rawPct}% ${nu.isLimit ? 'of max' : 'goal'}`;

    let guidance = '';
    if (nu.isLimit && t.max !== null && t.max !== undefined) {
      if (t.target !== null && t.target !== undefined && t.target < t.max) {
        guidance = `Goal: ≤${fmtVal(t.target, nu.dec)} · Max: ${fmtVal(t.max, nu.dec)} ${nu.unit}`;
      } else {
        guidance = `Max: ${fmtVal(t.max, nu.dec)} ${nu.unit}`;
      }
    } else {
      const parts = [];
      if (t.min !== null && t.min !== undefined && t.min > 0) parts.push(`Min: ${fmtVal(t.min, nu.dec)}`);
      parts.push(`Goal: ${fmtVal(t.target ?? 0, nu.dec)}`);
      if (t.max !== null && t.max !== undefined && t.max > 0) parts.push(`Max: ${fmtVal(t.max, nu.dec)}`);
      guidance = `${parts.join(' · ')} ${nu.unit}`;
    }

    const minTickHtml = (!nu.isLimit && t.min > 0 && denom > 0 && t.min < denom)
      ? `<div class="dbar-min-tick" style="left:${Math.min(98, Math.max(2, (t.min / denom) * 100)).toFixed(1)}%;" title="Min: ${fmtVal(t.min, nu.dec)} ${nu.unit}"></div>`
      : '';
    const cardBadge = st.goalMet
      ? '<span class="xp-check xp-check-gold" title="Goal met">★</span>'
      : st.minMet
        ? '<span class="xp-check" title="Minimum met">✓</span>'
        : '';

    return `
      <div class="dbar-card ${st.cardCls}${revCls}${overCls}"${overAttr}>
        <div class="dbar-title-row">
          <span class="dbar-title">
            ${cardBadge}
            ${nu.label}${revTag}${whyPill}
          </span>
          ${infoBtn}
        </div>
        <div class="dbar-track ${st.trackCls}">
          <div class="dbar-fill ${st.fillCls}" style="width:${fillPct}%;"></div>
          ${minTickHtml}
          <div class="dbar-labels num">
            <span>${fullLeft}</span>
            <span>${rightText}</span>
          </div>
        </div>
        <div class="dbar-meta num">
          <span>${guidance}</span>
          <span class="${st.txtCls}">${st.label}</span>
        </div>
        ${infoBlurbHtml}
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
              <span style="font-size:12px;font-weight:800;color:var(--txt-rose);">#${idx + 1}</span>
              <span style="font-size:18px;display:inline-flex;align-items:center;">${renderIcon(c.icon, 18)}</span>
              <div style="min-width:0;">
                <div style="font-size:13px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(c.name)}</div>
                <div class="num" style="font-size:11px;color:var(--text-dim);">×${fmtVal(c.qty, 2)} serving${c.qty === 1 ? '' : 's'}</div>
              </div>
            </div>
            <div class="num" style="text-align:right;flex-shrink:0;">
              <div style="font-size:13px;font-weight:800;color:var(--txt-rose);">+${fmtVal(c.amt, nu.dec)} ${nu.unit}</div>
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

export function renderXpTab(totals) {
  const hasLogs = hasDayLogs(store.currentDate);
  const bio = countBioGoals(totals, hasLogs);
  const minPct = bio.total > 0 ? ((bio.minMet / bio.total) * 100).toFixed(2) : '0';
  const goalPct = bio.total > 0 ? ((bio.goalMet / bio.total) * 100).toFixed(2) : '0';
  const overPct = bio.total > 0 ? ((bio.overCount / bio.total) * 100).toFixed(2) : '0';
  const overSpan = bio.overCount > 0 ? ` <span style="color:var(--txt-rose);">· ${bio.overCount} over</span>` : '';
  document.getElementById('bioScoreText').innerHTML = `<span style="color:var(--txt-emerald);">${bio.minMet}</span> <span style="color:var(--txt-gold);">(${bio.goalMet})</span> <span style="color:var(--text-dim);">/ ${bio.total}</span>${overSpan}`;
  document.getElementById('bioScoreFill').style.width = `${minPct}%`;
  const goalFill = document.getElementById('bioScoreGoalFill');
  if (goalFill) goalFill.style.width = `${goalPct}%`;
  const overFill = document.getElementById('bioScoreOverFill');
  if (overFill) overFill.style.width = `${overPct}%`;
  const bioBar = document.getElementById('bioScoreBar');
  if (bioBar) bioBar.classList.toggle('bar-full-over', bio.overCount > 0 && (bio.minMet + bio.overCount) >= bio.total);
  const overLeg = document.getElementById('bioOverLegend');
  if (overLeg) overLeg.classList.toggle('hidden', bio.overCount === 0);
  const bioCard = document.getElementById('bioScoreCard');
  bioCard.classList.toggle('complete', bio.minMet === bio.total && bio.total > 0);
  bioCard.classList.toggle('complete-gold', bio.goalMet === bio.total && bio.total > 0);

  const donutEl = document.getElementById('dailyMacroDonutStrip');
  if (donutEl) {
    const pKcal = Math.max(0, (totals.protein || 0) * 4);
    const cKcal = Math.max(0, (totals.totalCarbs || 0) * 4);
    const fKcal = Math.max(0, (totals.totalFat || 0) * 9);
    const mTot = pKcal + cKcal + fKcal;
    if (mTot > 0) {
      const pPct = Math.round((pKcal / mTot) * 100);
      const cPct = Math.round((cKcal / mTot) * 100);
      const fPct = Math.max(0, 100 - pPct - cPct);
      const r = 16;
      const circ = 2 * Math.PI * r;
      const pLen = (pKcal / mTot) * circ;
      const cLen = (cKcal / mTot) * circ;
      const fLen = (fKcal / mTot) * circ;
      donutEl.innerHTML = `
        <svg class="macro-donut-svg" viewBox="0 0 42 42" width="38" height="38" aria-label="Macro calorie split">
          <circle cx="21" cy="21" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="6"/>
          <circle cx="21" cy="21" r="${r}" fill="none" stroke="#10b981" stroke-width="6" stroke-dasharray="${pLen.toFixed(2)} ${circ.toFixed(2)}" transform="rotate(-90 21 21)"/>
          <circle cx="21" cy="21" r="${r}" fill="none" stroke="#38bdf8" stroke-width="6" stroke-dasharray="${cLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-pLen).toFixed(2)}" transform="rotate(-90 21 21)"/>
          <circle cx="21" cy="21" r="${r}" fill="none" stroke="#f59e0b" stroke-width="6" stroke-dasharray="${fLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-(pLen + cLen)).toFixed(2)}" transform="rotate(-90 21 21)"/>
        </svg>
        <div class="macro-donut-legend num">
          <span class="md-title">Macro Split</span>
          <span><i class="md-dot" style="background:#10b981;"></i>Pro <strong>${pPct}%</strong></span>
          <span><i class="md-dot" style="background:#38bdf8;"></i>Carb <strong>${cPct}%</strong></span>
          <span><i class="md-dot" style="background:#f59e0b;"></i>Fat <strong>${fPct}%</strong></span>
        </div>
      `;
      donutEl.classList.remove('hidden');
    } else {
      donutEl.classList.add('hidden');
    }
  }
  const scaleBadge = document.getElementById('dailyScaleBadge');
  if (scaleBadge) {
    const sf = getCalorieScaleFactor();
    const dyn = calcRollingCalorieBudget();
    const deltaTxt = dyn.enabled
      ? (dyn.appliedDelta === 0 ? (dyn.sourceLabel || 'auto') : `${dyn.sourceLabel || 'auto'} ${dyn.appliedDelta > 0 ? '+' : ''}${dyn.appliedDelta}`)
      : 'fixed';
    scaleBadge.textContent = store.state.ui?.autoScaleTargets === false
      ? `(${Math.round(dyn.effectiveTarget).toLocaleString()} kcal · ${deltaTxt})`
      : `(${Math.round(dyn.effectiveTarget).toLocaleString()} kcal · ${deltaTxt} · fuel ${sf.toFixed(2)}×)`;
  }


  const q = (document.getElementById('xpSearchInput').value || '').trim().toLowerCase();
  const compact = !!store.state.ui.xpCompact;
  document.getElementById('xpCompactToggle').textContent = compact ? 'Expanded View' : 'Compact View';
  const match = n => !q || n.label.toLowerCase().includes(q) || n.key.toLowerCase().includes(q);

  renderXpGroup('macrosXpList',     'hdr-macro',      NUTRIENTS.filter(n => n.group === 'macro' && match(n)), totals, compact, hasLogs);
  renderXpGroup('coreMicrosXpList', 'hdr-core-micro', NUTRIENTS.filter(n => n.group === 'micro' && match(n)), totals, compact, hasLogs);

  document.querySelectorAll('#tab-xp [data-nutr-info]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      const k = btn.dataset.nutrInfo;
      if (expandedNutrientInfo.has(k)) expandedNutrientInfo.delete(k);
      else expandedNutrientInfo.add(k);
      renderXpTab(calcDayNutrients(store.currentDate));
    });
  });
  document.querySelectorAll('#tab-xp [data-over-nutr]').forEach(el => {
    el.addEventListener('click', ev => {
      if (ev.target.closest('[data-nutr-info]') || ev.target.closest('[data-nutr-blurb]')) return;
      openCulpritModal(el.dataset.overNutr);
    });
    el.addEventListener('keydown', ev => {
      if (ev.target.closest('[data-nutr-info]')) return;
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openCulpritModal(el.dataset.overNutr); }
    });
  });
}

/* ==================== TARGETS MODAL ==================== */
export const targetsBackdrop = document.getElementById('targetsModalBackdrop');
function renderTargetsRows() {
  const autoScale = store.state.ui?.autoScaleTargets !== false;
  const dyn = calcRollingCalorieBudget();
  const sf = getCalorieScaleFactor();
  const chk = document.getElementById('autoScaleTargetsChk');
  const note = document.getElementById('autoScaleTargetsNote');
  if (chk) chk.checked = autoScale;
  if (note) {
    note.innerHTML = autoScale
      ? `Auto-scaling <strong>fuel macros</strong> (Carbs, Fat, Fiber, Sat Fat, Sugars) by <strong>${sf.toFixed(2)}×</strong> — Protein &amp; micros stay fixed`
      : 'Fuel macro auto-scaling off — editing all raw fixed targets directly';
  }
  const dynChk = document.getElementById('dynamicCaloriesChk');
  const dynNote = document.getElementById('dynamicCaloriesNote');
  if (dynChk) dynChk.checked = dyn.enabled;
  if (dynNote) {
    if (!dyn.enabled) {
      dynNote.innerHTML = 'Auto-calibrating calorie budget off — using static daily calorie target';
    } else if (dyn.loggedDays === 0 && dyn.appliedDelta === 0) {
      dynNote.innerHTML = `Auto-calibrating (<strong>${dyn.sourceLabel}</strong>): <strong>${Math.round(dyn.baseTarget).toLocaleString()} kcal</strong>/day (7d rolling ±300 kcal)`;
    } else {
      const sign = dyn.appliedDelta > 0 ? '+' : '';
      const bankSign = dyn.rawBank > 0 ? '+' : '';
      dynNote.innerHTML = `Auto-calibrating (<strong>${dyn.sourceLabel}</strong>): <strong>${Math.round(dyn.baseTarget).toLocaleString()}</strong> ${sign}${dyn.appliedDelta} = <strong>${Math.round(dyn.effectiveTarget).toLocaleString()} kcal</strong> today (bank ${bankSign}${dyn.rawBank} kcal)`;
    }
  }
  document.getElementById('targetsRowsContainer').innerHTML = NUTRIENTS.map(nu => {
    const t = nu.key === 'calories'
      ? ((store.state.targets && store.state.targets.calories) || { min: nu.min, target: nu.target, warn: nu.warn, max: nu.max })
      : getEffectiveTarget(nu.key);
    const v = x => (x === null || x === undefined) ? '' : x;
    const tag = (autoScale && isCalorieScaledNutrient(nu.key))
      ? ' <span style="font-size:9.5px;color:var(--sky);font-weight:600;">· scaled</span>'
      : '';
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
const dynCalChk = document.getElementById('dynamicCaloriesChk');
if (dynCalChk) {
  dynCalChk.addEventListener('change', ev => {
    store.state.ui.dynamicCalories = !!ev.target.checked;
    saveState();
    renderTargetsRows();
    store.render(false);
  });
}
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
      store.state.targets[k][f] = (autoScale && isCalorieScaledNutrient(k) && oldScale > 0)
        ? Math.round((entered / oldScale) * 100) / 100
        : entered;
    }
  });
  saveState(); closeTargetsModal(); store.render(false);
  toast(autoScale ? `Targets saved (fuel macros ${getCalorieScaleFactor().toFixed(2)}×)` : 'Targets updated');
});
document.getElementById('resetTargetsBtn').addEventListener('click', () => {
  const prevTargets = JSON.parse(JSON.stringify(store.state.targets));
  store.state.targets = defaultTargets(); saveState(); openTargetsModal(); store.render(false);
  toast('Targets reset to defaults', {
    onUndo: () => {
      store.state.targets = prevTargets; saveState();
      if (targetsBackdrop.classList.contains('open')) openTargetsModal();
      store.render(false);
      toast('Restored previous targets');
    }
  });
});
