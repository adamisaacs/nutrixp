import { NUTRIENTS } from './constants.js';
import {
  ensureDay, esc, fmtDateLabel, fmtMoney, fmtTime12, fmtVal, getLogicalTodayKey, isLateNightTimestamp, normalizeQty, nowTime, openConfirm, parseDateKey, parseLogicalMins, renderIcon, saveState, shiftDateKey, store, toast, uid
} from './store.js';
import {
  applyEntryPantryDelta, calcFoodCost, calcFoodNutrients, calcItemNutrients, captureDayStatus, createEntrySnapshot, diffDailyFlair, getEffectiveTarget, getEntryCost, getEntryDisplay, getEntryNutrients, getFoodPantryStatus, getIngredient, isDayIncomplete, setDayIncomplete
} from './nutrition.js';
import {
  REC_MODES, getFoodQualityBadges, getRecommendedFoods
} from './recommend.js';
import {
  openBuilder
} from './modals.js';
import {
  renderIngThumb
} from './photos.js';

const FOOD_SORT_LABELS = {
  'alpha-asc': 'A–Z',
  'cal-desc':  'Calories ↓',
  'cal-asc':   'Calories ↑',
  'pro-desc':  'Protein ↓',
  'cost-asc':  'Cost ↑',
  'cost-desc': 'Cost ↓',
  'recent':    'Recent'
};

function getSortedFoods() {
  const mode = store.state.ui.foodSort || 'alpha-asc';
  const withMeta = store.state.foods.map((food, idx) => ({
    food,
    idx,
    n: calcFoodNutrients(food),
    cost: calcFoodCost(food)
  }));
  withMeta.sort((a, b) => {
    if (mode === 'cal-desc')  return (b.n.calories - a.n.calories) || a.food.name.localeCompare(b.food.name);
    if (mode === 'cal-asc')   return (a.n.calories - b.n.calories) || a.food.name.localeCompare(b.food.name);
    if (mode === 'pro-desc')  return (b.n.protein - a.n.protein) || a.food.name.localeCompare(b.food.name);
    if (mode === 'cost-asc')  return (a.cost - b.cost) || a.food.name.localeCompare(b.food.name);
    if (mode === 'cost-desc') return (b.cost - a.cost) || a.food.name.localeCompare(b.food.name);
    if (mode === 'recent')    return b.idx - a.idx;
    return a.food.name.localeCompare(b.food.name);
  });
  return withMeta;
}

const MEAL_FILTER_KEYS = ['breakfast', 'lunch', 'dinner', 'snack'];
const FOOD_MEAL_LABELS = {
  all: 'All',
  breakfast: 'B',
  lunch: 'L',
  dinner: 'D',
  snack: 'S',
  'in-pantry': 'Pantry',
  eaten: 'Eaten',
  'not-eaten': 'Uneaten'
};

function getActiveFoodFilters() {
  const ui = store.state?.ui || {};
  if (Array.isArray(ui.foodFilters)) {
    return ui.foodFilters.filter(k => k && k !== 'all' && FOOD_MEAL_LABELS[k]);
  }
  const legacy = ui.foodMealFilter;
  if (legacy && legacy !== 'all' && FOOD_MEAL_LABELS[legacy]) return [legacy];
  return [];
}

function formatFoodFilterLabel(filters) {
  if (!filters.length) return 'All';
  if (filters.length === 1) return FOOD_MEAL_LABELS[filters[0]] || 'Filter';
  const onlyMeals = filters.every(f => MEAL_FILTER_KEYS.includes(f));
  if (onlyMeals) return filters.map(f => FOOD_MEAL_LABELS[f]).join('·');
  return `${filters.length} active`;
}

function matchesFoodFilters(food, filters, eatenFoodIds) {
  if (!filters.length) return true;
  const mealSel = filters.filter(f => MEAL_FILTER_KEYS.includes(f));
  if (mealSel.length > 0) {
    const fMeals = Array.isArray(food.mealTypes) ? food.mealTypes : [];
    if (!mealSel.some(m => fMeals.includes(m))) return false;
  }
  if (filters.includes('in-pantry')) {
    const ps = getFoodPantryStatus(food);
    if (ps.hasItems && !ps.inStock) return false;
  }
  if (filters.includes('eaten')) {
    if (!eatenFoodIds.has(food.id)) return false;
  }
  if (filters.includes('not-eaten')) {
    if (eatenFoodIds.has(food.id)) return false;
  }
  return true;
}

function closeFoodSortMenu() {
  const menu = document.getElementById('foodSortMenu');
  const btn = document.getElementById('foodSortBtn');
  if (menu) menu.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function closeFoodMealMenu() {
  const menu = document.getElementById('foodMealFilterMenu');
  const btn = document.getElementById('foodMealFilterBtn');
  if (menu) menu.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

document.getElementById('todayLogToggle').addEventListener('click', () => {
  store.state.ui.logSectionOpen = store.state.ui.logSectionOpen === false ? true : false;
  saveState();
  renderFoodsTab();
});
document.getElementById('sortedFoodsToggle').addEventListener('click', () => {
  store.state.ui.foodsSectionOpen = store.state.ui.foodsSectionOpen === false ? true : false;
  saveState();
  renderFoodsTab();
});
document.getElementById('foodSortBtn').addEventListener('click', ev => {
  ev.stopPropagation();
  closeFoodMealMenu();
  const menu = document.getElementById('foodSortMenu');
  const isOpen = !menu.classList.contains('hidden');
  menu.classList.toggle('hidden', isOpen);
  ev.currentTarget.setAttribute('aria-expanded', String(!isOpen));
});
document.querySelectorAll('#foodSortMenu .sort-opt').forEach(opt => {
  opt.addEventListener('click', ev => {
    ev.stopPropagation();
    store.state.ui.foodSort = opt.dataset.sort;
    store.state.ui.foodRecOnly = false;
    saveState();
    closeFoodSortMenu();
    renderFoodsTab();
  });
});
const foodMealFilterBtn = document.getElementById('foodMealFilterBtn');
if (foodMealFilterBtn) {
  foodMealFilterBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    if (store.state.ui.foodRecOnly) return;
    closeFoodSortMenu();
    const menu = document.getElementById('foodMealFilterMenu');
    if (!menu) return;
    const isOpen = !menu.classList.contains('hidden');
    menu.classList.toggle('hidden', isOpen);
    ev.currentTarget.setAttribute('aria-expanded', String(!isOpen));
  });
}
document.querySelectorAll('#foodMealFilterMenu .sort-opt').forEach(opt => {
  opt.addEventListener('click', ev => {
    ev.stopPropagation();
    const key = opt.dataset.mealFilter || 'all';
    if (key === 'all') {
      store.state.ui.foodFilters = [];
      store.state.ui.foodMealFilter = 'all';
      saveState();
      closeFoodMealMenu();
      renderFoodsTab();
      return;
    }
    const cur = new Set(getActiveFoodFilters());
    if (cur.has(key)) cur.delete(key);
    else {
      if (key === 'eaten') cur.delete('not-eaten');
      if (key === 'not-eaten') cur.delete('eaten');
      cur.add(key);
    }
    store.state.ui.foodFilters = [...cur];
    store.state.ui.foodMealFilter = cur.size === 1 ? [...cur][0] : 'all';
    saveState();
    renderFoodsTab();
  });
});
document.addEventListener('click', ev => {
  if (!ev.target.closest('#foodSortWrap')) closeFoodSortMenu();
  if (!ev.target.closest('#foodMealWrap')) closeFoodMealMenu();
});

const foodRecToggleBtn = document.getElementById('foodRecToggleBtn');
if (foodRecToggleBtn) {
  foodRecToggleBtn.addEventListener('click', () => {
    const nextRec = !store.state.ui.foodRecOnly;
    store.state.ui.foodRecOnly = nextRec;
    if (nextRec) {
      store.state.ui.foodFilters = [];
      store.state.ui.foodMealFilter = 'all';
      closeFoodMealMenu();
    }
    saveState();
    renderFoodsTab();
  });
}

document.getElementById('incompleteDayBtn')?.addEventListener('click', () => {
  const next = !isDayIncomplete(store.currentDate);
  setDayIncomplete(store.currentDate, next);
  saveState();
  toast(next ? 'Marked Incomplete — excluded from averages & TDEE' : 'Restored day into averages & TDEE');
  store.render(false);
});

export const logDetailBackdrop = document.getElementById('logDetailBackdrop');
export function closeLogDetail() {
  if (logDetailBackdrop) logDetailBackdrop.classList.remove('open');
}
document.getElementById('closeLogDetailBtn')?.addEventListener('click', closeLogDetail);
document.getElementById('okLogDetailBtn')?.addEventListener('click', closeLogDetail);
logDetailBackdrop?.addEventListener('click', ev => { if (ev.target === logDetailBackdrop) closeLogDetail(); });

function openLogDetail(entryId) {
  const entries = store.state.days[store.currentDate]?.modules?.nutrition?.entries || [];
  const entry = entries.find(x => x.id === entryId);
  if (!entry || !logDetailBackdrop) return;

  const disp = getEntryDisplay(entry);
  const q = normalizeQty(entry.qty) || 1;
  const unitNutr = getEntryNutrients(entry);
  const unitCost = getEntryCost(entry);
  const totCost = unitCost * q;
  const food = entry.foodId ? store.state.foods.find(f => f.id === entry.foodId) : null;

  const titleEl = document.getElementById('logDetailTitle');
  const subEl = document.getElementById('logDetailSub');
  const bodyEl = document.getElementById('logDetailBody');
  if (titleEl) titleEl.innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px;">${renderIcon(disp.icon, 20)}<span>${esc(disp.name)}</span></span>`;
  if (subEl) {
    subEl.textContent = `${fmtTime12(entry.timestamp)} · ${fmtVal(q, 2)}× serving${q === 1 ? '' : 's'}${totCost > 0 ? ' · ' + fmtMoney(totCost) : ''}${entry.isQuick ? ' · One-off Quick Log' : ''}`;
  }

  let ingHtml = '';
  if (food && Array.isArray(food.items) && food.items.length > 0) {
    const rows = food.items.map(it => {
      const ing = getIngredient(it.ingId);
      const ingName = ing ? ing.name : 'Removed Ingredient';
      const baseAmt = Number(it.amount) || 0;
      const totAmt = normalizeQty(baseAmt * q);
      const itKcal = Math.round((calcItemNutrients(it).calories || 0) * q);
      const mathNote = q !== 1 ? `<span class="log-detail-math">(${fmtVal(q, 2)} × ${fmtVal(baseAmt, 2)})</span>` : '';
      return `
        <div class="log-detail-ing-row">
          <span class="log-detail-ing-name">${renderIngThumb(it.ingId, 24)}<span>${esc(ingName)}</span></span>
          <span class="log-detail-ing-amt num"><strong>${fmtVal(totAmt, 2)} ${esc(it.unit || '')}</strong> ${mathNote}<span class="log-detail-kcal">${itKcal} kcal</span></span>
        </div>
      `;
    }).join('');
    ingHtml = `
      <div class="log-detail-section">
        <div class="log-detail-sec-title">Total Ingredients${q !== 1 ? ` (${fmtVal(q, 2)}× combined)` : ''}</div>
        <div class="log-detail-ing-list">${rows}</div>
      </div>
    `;
  } else {
    const note = entry.isQuick
      ? 'One-off Quick Log entry (no ingredient recipe).'
      : 'Direct nutrition food (no ingredient breakdown).';
    ingHtml = `<div class="log-detail-note">${note}</div>`;
  }

  const scaled = {};
  for (const nu of NUTRIENTS) scaled[nu.key] = (Number(unitNutr[nu.key]) || 0) * q;

  const macroStrip = `
    <div class="log-detail-macros">
      <div class="log-detail-macro"><div class="ldm-val num">${fmtVal(scaled.calories, 0)}</div><div class="ldm-lbl">kcal</div></div>
      <div class="log-detail-macro"><div class="ldm-val num" style="color:var(--txt-sky);">${fmtVal(scaled.protein, 1)}g</div><div class="ldm-lbl">Protein</div></div>
      <div class="log-detail-macro"><div class="ldm-val num" style="color:var(--txt-amber);">${fmtVal(scaled.totalCarbs, 1)}g</div><div class="ldm-lbl">Carbs</div></div>
      <div class="log-detail-macro"><div class="ldm-val num" style="color:var(--txt-emerald);">${fmtVal(scaled.totalFat, 1)}g</div><div class="ldm-lbl">Fat</div></div>
    </div>
  `;

  const detailRows = NUTRIENTS
    .filter(nu => !['calories', 'protein', 'totalCarbs', 'totalFat'].includes(nu.key))
    .filter(nu => (scaled[nu.key] || 0) > 0)
    .map(nu => `
      <div class="log-detail-nutr-row">
        <span>${esc(nu.label)}</span>
        <span class="num"><strong>${fmtVal(scaled[nu.key], nu.dec)}</strong> ${nu.unit}</span>
      </div>
    `).join('');

  if (bodyEl) {
    bodyEl.innerHTML = `
      ${macroStrip}
      ${ingHtml}
      ${detailRows ? `
        <div class="log-detail-section">
          <div class="log-detail-sec-title">Full Nutrition Breakdown</div>
          <div class="log-detail-nutr-grid">${detailRows}</div>
        </div>
      ` : ''}
    `;
  }
  logDetailBackdrop.classList.add('open');
}

function getMealFilter() {
  return getActiveFoodFilters();
}

export function renderFoodsTab() {

  const day = store.state.days[store.currentDate];
  const entries = (day && day.modules && day.modules.nutrition && day.modules.nutrition.entries) || [];

  // 1. TODAY'S LOG (always visible so + Quick Log lives at its bottom)
  const logSection = document.getElementById('todayLogSection');
  const logOpen = store.state.ui.logSectionOpen !== false;
  const isEmpty = entries.length === 0;
  logSection.classList.remove('hidden');
  logSection.classList.toggle('is-empty', isEmpty);
  logSection.classList.toggle('collapsed', !logOpen);
  document.getElementById('todayLogToggle').setAttribute('aria-expanded', String(logOpen));
  document.getElementById('todayLogBody').classList.toggle('hidden', !logOpen);

  const todayKey = getLogicalTodayKey();
  const logLabel = store.currentDate === todayKey
    ? "Today's Log"
    : store.currentDate === shiftDateKey(todayKey, -1)
      ? "Yesterday's Log"
      : `${parseDateKey(store.currentDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} Log`;
  document.getElementById('todayLogTitle').textContent = logLabel;
  document.getElementById('logCountPill').textContent = String(entries.length);
  const isInc = isDayIncomplete(store.currentDate);
  const summaryPill = document.getElementById('logSummaryPill');
  const clearBtn = document.getElementById('clearDayBtn');
  const incBtn = document.getElementById('incompleteDayBtn');
  const incBanner = document.getElementById('incompleteDayBanner');
  if (summaryPill) summaryPill.classList.toggle('hidden', isEmpty);
  if (clearBtn) clearBtn.classList.toggle('hidden', isEmpty);
  if (incBtn) {
    incBtn.classList.toggle('hidden', isEmpty && !isInc);
    incBtn.classList.toggle('active', isInc);
    incBtn.setAttribute('aria-pressed', String(isInc));
    incBtn.textContent = isInc ? '✓ Incomplete' : 'Incomplete';
  }

  let totalKcal = 0, totalCost = 0;
  if (isEmpty) {
    document.getElementById('todayLogRows').innerHTML =
      '<div class="log-empty-hint">Nothing logged yet — tap a food below or use + Quick Log for a one-off meal.</div>';
  } else {
    const ordered = entries.map((e, idx) => ({ e, idx, lm: parseLogicalMins(e.timestamp) ?? 9999 }))
      .sort((a, b) => (a.lm - b.lm) || (a.idx - b.idx));

    document.getElementById('todayLogRows').innerHTML = ordered.map(({ e }) => {
      const disp = getEntryDisplay(e);
      const q = normalizeQty(e.qty) || 1;
      const kcal = (Number(getEntryNutrients(e).calories) || 0) * q;
      const fc = getEntryCost(e) * q;
      const isLateNight = isLateNightTimestamp(e.timestamp);
      totalKcal += kcal;
      totalCost += fc;
      return `
        <div class="log-row">
          <div class="log-row-left">
            <input class="log-time-input" type="time" value="${esc(e.timestamp)}" data-edit-time="${e.id}" aria-label="Edit time" />
            ${isLateNight ? '<span class="late-night-badge" title="Logged after midnight (end of this logical day)">+1d</span>' : ''}
            <button type="button" class="log-row-main clickable" data-log-detail="${e.id}" title="View total ingredients & nutrition facts">
              <span>${renderIcon(disp.icon, 18)}</span>
              <span class="log-row-name">${esc(disp.name)}</span>
              ${e.isQuick ? '<span class="quick-badge">one-off</span>' : ''}
            </button>
          </div>
          <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
            <div class="log-qty-wrap">
              <button type="button" class="log-qty-btn" data-qty-step="-0.25" data-qty-id="${e.id}" title="Decrease 0.25">−</button>
              <input class="log-qty-input num" type="number" step="0.25" min="0.05" value="${fmtVal(q, 2)}" data-qty-input="${e.id}" aria-label="Quantity" />
              <button type="button" class="log-qty-btn" data-qty-step="0.25" data-qty-id="${e.id}" title="Increase 0.25">+</button>
            </div>
            <button type="button" class="stamp-del" data-row-del="${e.id}" title="Remove entry" style="font-size:15px;padding:0 2px;">×</button>
          </div>
        </div>
      `;
    }).join('');

    document.getElementById('logSummaryPill').textContent = `${fmtVal(totalKcal, 0)} kcal${totalCost > 0 ? ' · ' + fmtMoney(totalCost) : ''}`;

    document.querySelectorAll('[data-edit-time]').forEach(inp => inp.addEventListener('change', () => {
      const entry = ensureDay(store.currentDate).modules.nutrition.entries.find(x => x.id === inp.dataset.editTime);
      if (entry && inp.value) { entry.timestamp = inp.value; saveState(); store.render(false); }
    }));
    document.querySelectorAll('[data-qty-step]').forEach(btn => btn.addEventListener('click', () => {
      const entry = ensureDay(store.currentDate).modules.nutrition.entries.find(x => x.id === btn.dataset.qtyId);
      if (!entry) return;
      const before = captureDayStatus(store.currentDate);
      const prevQty = normalizeQty(entry.qty) || 1;
      const next = normalizeQty(prevQty + Number(btn.dataset.qtyStep));
      if (next <= 0) removeEntry(entry.id);
      else {
        entry.qty = next;
        applyEntryPantryDelta(entry, next - prevQty);
        saveState();
        diffDailyFlair(before, store.currentDate);
        store.render(false);
      }
    }));
    document.querySelectorAll('[data-qty-input]').forEach(inp => inp.addEventListener('change', () => {
      const entry = ensureDay(store.currentDate).modules.nutrition.entries.find(x => x.id === inp.dataset.qtyInput);
      if (!entry) return;
      const before = captureDayStatus(store.currentDate);
      const prevQty = normalizeQty(entry.qty) || 1;
      const next = normalizeQty(inp.value);
      if (next <= 0) removeEntry(entry.id);
      else {
        entry.qty = next;
        applyEntryPantryDelta(entry, next - prevQty);
        saveState();
        diffDailyFlair(before, store.currentDate);
        store.render(false);
      }
    }));
    document.querySelectorAll('[data-log-detail]').forEach(btn => btn.addEventListener('click', () => openLogDetail(btn.dataset.logDetail)));
    document.querySelectorAll('[data-row-del]').forEach(btn => btn.addEventListener('click', () => removeEntry(btn.dataset.rowDel)));
  }

  // Incomplete day banner (active notice OR gentle past low-cal prompt)
  if (incBanner) {
    const calTarget = Number(getEffectiveTarget('calories', store.currentDate)?.target) || 2000;
    const isPastLowCal = !isInc && !isEmpty && store.currentDate < todayKey && totalKcal > 0 && calTarget > 0 && totalKcal < calTarget * 0.5;
    if (isInc) {
      incBanner.className = 'inc-day-banner is-active';
      incBanner.innerHTML = `
        <span>Excluded from averages, TDEE &amp; trends — entries stay visible.</span>
        <button type="button" class="inc-banner-act" data-inc-set="0">Restore</button>
      `;
    } else if (isPastLowCal) {
      const pct = Math.round((totalKcal / calTarget) * 100);
      incBanner.className = 'inc-day-banner is-prompt';
      incBanner.innerHTML = `
        <span>Only ${pct}% of calorie target logged on this past day — exclude from averages?</span>
        <button type="button" class="inc-banner-act" data-inc-set="1">Mark Incomplete</button>
      `;
    } else {
      incBanner.className = 'inc-day-banner hidden';
      incBanner.innerHTML = '';
    }
    incBanner.querySelectorAll('[data-inc-set]').forEach(btn => {
      btn.addEventListener('click', () => {
        const flag = btn.dataset.incSet === '1';
        setDayIncomplete(store.currentDate, flag);
        saveState();
        toast(flag ? 'Marked Incomplete — excluded from averages & TDEE' : 'Restored day into averages & TDEE');
        store.render(false);
      });
    });
  }

  // 2. SORTED FOODS (collapsible database below Today's Log)
  const foodsSection = document.getElementById('sortedFoodsSection');
  const foodsOpen = store.state.ui.foodsSectionOpen !== false;
  foodsSection.classList.toggle('collapsed', !foodsOpen);
  document.getElementById('sortedFoodsToggle').setAttribute('aria-expanded', String(foodsOpen));
  document.getElementById('sortedFoodsBody').classList.toggle('hidden', !foodsOpen);
  const recOnly = !!store.state.ui.foodRecOnly;
  const recBtn = document.getElementById('foodRecToggleBtn');
  if (recBtn) {
    recBtn.classList.toggle('active', recOnly);
    recBtn.setAttribute('aria-pressed', String(recOnly));
  }
  const sortMode = store.state.ui.foodSort || 'alpha-asc';
  document.getElementById('foodSortLabel').textContent = FOOD_SORT_LABELS[sortMode] || 'A–Z';
  document.querySelectorAll('#foodSortMenu .sort-opt').forEach(opt => {
    opt.classList.toggle('active', !recOnly && opt.dataset.sort === sortMode);
  });

  const activeFilters = recOnly ? [] : getActiveFoodFilters();
  const mealLbl = document.getElementById('foodMealFilterLabel');
  if (mealLbl) mealLbl.textContent = recOnly ? 'All' : formatFoodFilterLabel(activeFilters);
  const mealBtn = document.getElementById('foodMealFilterBtn');
  if (mealBtn) {
    mealBtn.disabled = recOnly;
    mealBtn.classList.toggle('is-disabled', recOnly);
    mealBtn.classList.toggle('is-filtered', !recOnly && activeFilters.length > 0);
    if (recOnly) closeFoodMealMenu();
  }

  const eatenSetForCounts = new Set(entries.filter(e => e.foodId).map(e => e.foodId));
  const FOOD_FILTER_BASE_LABELS = {
    all: 'All Foods',
    breakfast: 'Breakfast',
    lunch: 'Lunch',
    dinner: 'Dinner',
    snack: 'Snack',
    'in-pantry': 'In Pantry',
    eaten: 'Have Eaten Today',
    'not-eaten': "Haven't Eaten Today"
  };
  const countFoodFilter = (k) => {
    const allF = store.state.foods || [];
    if (k === 'all') return allF.length;
    let testFilters;
    if (MEAL_FILTER_KEYS.includes(k)) {
      testFilters = [...activeFilters.filter(f => !MEAL_FILTER_KEYS.includes(f)), k];
    } else if (k === 'eaten' || k === 'not-eaten') {
      testFilters = [...activeFilters.filter(f => f !== 'eaten' && f !== 'not-eaten'), k];
    } else {
      testFilters = activeFilters.includes(k) ? activeFilters : [...activeFilters, k];
    }
    return allF.filter(f => matchesFoodFilters(f, testFilters, eatenSetForCounts)).length;
  };
  document.querySelectorAll('#foodMealFilterMenu .sort-opt').forEach(opt => {
    const k = opt.dataset.mealFilter;
    const on = k === 'all' ? activeFilters.length === 0 : activeFilters.includes(k);
    opt.classList.toggle('active', on);
    if (opt.getAttribute('role') === 'menuitemcheckbox') opt.setAttribute('aria-checked', String(on));
    const lblSpan = opt.querySelector('span:first-child');
    if (lblSpan && FOOD_FILTER_BASE_LABELS[k]) {
      lblSpan.textContent = `${FOOD_FILTER_BASE_LABELS[k]} (${countFoodFilter(k)})`;
    }
  });

  const recBanner = document.getElementById('recTimeBanner');
  const grid = document.getElementById('foodsGrid');
  grid.classList.toggle('rec-mode', recOnly);
  if (recOnly) {
    const recMode = REC_MODES.some(m => m.id === store.state.ui.recMode) ? store.state.ui.recMode : 'balanced';
    const { picks, todLabel, contextSummary, fallbackNote } = getRecommendedFoods(entries, activeFilters, recMode);
    if (recBanner) {
      const modePills = REC_MODES.map(m =>
        `<button type="button" class="rec-mode-pill${m.id === recMode ? ' active' : ''}" data-rec-mode="${m.id}">${m.label}</button>`
      ).join('');
      recBanner.innerHTML = `
        <div class="rec-banner-head">
          <span class="rec-banner-title">★ ${esc(todLabel)}</span>
          <span class="rec-banner-meta num">${esc(contextSummary)}</span>
        </div>
        ${fallbackNote ? `<div class="rec-fallback-note">${esc(fallbackNote)}</div>` : ''}
        <div class="rec-mode-bar" role="group" aria-label="Recommendation focus">${modePills}</div>
      `;
      recBanner.classList.remove('hidden');
      recBanner.querySelectorAll('[data-rec-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          store.state.ui.recMode = btn.dataset.recMode;
          saveState();
          renderFoodsTab();
        });
      });
    }
    document.getElementById('sortedFoodsCountPill').textContent = String(picks.length);
    if (picks.length === 0) {
      grid.innerHTML = `
        <div class="rec-empty-card">
          <div style="font-size:13px;font-weight:700;color:var(--text);margin-bottom:4px;">★ Recommended Meals</div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;line-height:1.45;">Add a few saved foods first so NutriXP can rank your best options anytime you're hungry.</div>
          <button type="button" class="btn" id="showAllFoodsBtn" style="height:30px;font-size:12px;padding:0 12px;">Show All Foods</button>
        </div>
      `;
      const showAll = document.getElementById('showAllFoodsBtn');
      if (showAll) showAll.addEventListener('click', () => { store.state.ui.foodRecOnly = false; saveState(); renderFoodsTab(); });
      return;
    }

    grid.innerHTML = picks.map(({ food, n, cost, qBadges, tier, tierLabel, flipsToGoal, flipsToMin, flipsToOver, pros, cons, hasItems, inStock, stockReady, missing }, idx) => {
      const proSpan = `<span class="food-pro-pill">· ${fmtVal(n.protein || 0, 0)}g P</span>`;
      const priceSpan = cost > 0 ? `<span class="food-price-pill">· ${fmtMoney(cost)}</span>` : '';
      const stockTag = !hasItems
        ? '<span style="color:var(--text-dim);">No pantry needed</span>'
        : inStock
          ? '<span class="food-stock-ok">✓ In pantry</span>'
          : `<span class="food-stock-miss">Need ${esc(missing[0] || 'items')}${missing.length > 1 ? ` +${missing.length - 1}` : ''}</span>`;
      const flipParts = [];
      if (flipsToGoal > 0) flipParts.push(`<span class="rfp-star">+${flipsToGoal} ★</span>`);
      if (flipsToMin > 0) flipParts.push(`<span class="rfp-check">+${flipsToMin} ✓</span>`);
      if (flipsToOver > 0) flipParts.push(`<span class="rfp-over">+${flipsToOver} ✕</span>`);
      const flipBadge = flipParts.length ? `<span class="rec-flip-pill num" title="Daily goals impact of 1 serving (+★ goal, +✓ min, +✕ over max)">${flipParts.join(' ')}</span>` : '';
      const prosHtml = pros.map(p => `<div class="rec-pc-item pro"><span>+</span><span>${esc(p)}</span></div>`).join('');
      const consHtml = cons.length
        ? cons.map(c => `<div class="rec-pc-item con"><span>−</span><span>${esc(c)}</span></div>`).join('')
        : `<div class="rec-pc-item clean"><span>✓</span><span>No major drawbacks</span></div>`;
      return `
        <div class="food-card rec-pick-card rec-tier-${tier}${stockReady ? '' : ' rec-missing-card'}" data-log-food="${food.id}" role="button" tabindex="0">
          <div class="rec-card-badges">
            <span class="rec-rank-pill num">#${idx + 1}</span>
            <span class="rec-tier-pill ${tier}">${esc(tierLabel)}</span>
            ${flipBadge}
          </div>
          <div class="food-card-top">
            <div class="food-emoji">${renderIcon(food.icon || '🍽️', 24)}</div>
            <div class="food-card-meta">
              <div class="food-card-name">${esc(food.name)}</div>
              <div class="food-card-kcal num">${fmtVal(n.calories, 0)} kcal ${proSpan}${priceSpan}${(Array.isArray(food.mealTypes) && food.mealTypes.length) ? ` <span class="food-meal-tag">${food.mealTypes.map(m => m[0].toUpperCase()).join('·')}</span>` : ''}${qBadges.pillsHtml}</div>
            </div>
          </div>
          <div class="rec-procon-grid">
            <div class="rec-pc-col rec-pc-pros">
              <div class="rec-pc-hdr">Positives</div>
              ${prosHtml}
            </div>
            <div class="rec-pc-col rec-pc-cons">
              <div class="rec-pc-hdr">Drawbacks</div>
              ${consHtml}
            </div>
          </div>
          <div class="food-card-bottom">
            <div class="food-log-info">${stockTag}</div>
            <div class="food-card-actions">
              <button type="button" class="rec-half-btn num" data-half-food="${food.id}" title="Log half serving (0.5×)">½×</button>
              <button type="button" class="icon-btn" data-edit-food="${food.id}" title="Edit food">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  } else {
    if (recBanner) recBanner.classList.add('hidden');
    const eatenIdsToday = new Set(entries.map(e => e.foodId).filter(Boolean));
    const allSorted = getSortedFoods();
    const sortedFoods = activeFilters.length === 0
      ? allSorted
      : allSorted.filter(({ food }) => matchesFoodFilters(food, activeFilters, eatenIdsToday));
    document.getElementById('sortedFoodsCountPill').textContent = String(sortedFoods.length);
    const cardsHtml = sortedFoods.map(({ food, n, cost }) => {
      const myEntries = entries.filter(e => e.foodId === food.id);
      const count = normalizeQty(myEntries.reduce((a, e) => a + (normalizeQty(e.qty) || 1), 0));
      const proSpan = `<span class="food-pro-pill">· ${fmtVal(n.protein || 0, 0)}g P</span>`;
      const priceSpan = cost > 0 ? `<span class="food-price-pill">· ${fmtMoney(cost)}</span>` : '';
      const qBadges = getFoodQualityBadges(n);

      return `
        <div class="food-card${count > 0 ? ' logged' : ''}" data-log-food="${food.id}" role="button" tabindex="0">
          <div class="food-card-top">
            <div class="food-emoji">${renderIcon(food.icon || '🍽️', 24)}</div>
            <div class="food-card-meta">
              <div class="food-card-name">${esc(food.name)}</div>
              <div class="food-card-kcal num">${fmtVal(n.calories, 0)} kcal ${proSpan}${priceSpan}${(Array.isArray(food.mealTypes) && food.mealTypes.length) ? ` <span class="food-meal-tag">${food.mealTypes.map(m => m[0].toUpperCase()).join('·')}</span>` : ''}${qBadges.pillsHtml}</div>
            </div>
          </div>

          <div class="food-card-bottom">
            <div class="food-log-info">
              ${(() => {
                if (count > 0) return `<span class="qty-badge num">×${fmtVal(count, 2)} logged</span>`;
                const ps = getFoodPantryStatus(food);
                if (ps.hasItems && ps.inStock) return '<span class="food-stock-ok">✓ In pantry</span>';
                if (ps.hasItems && ps.missing.length) return `<span class="food-stock-miss">Low/out</span>`;
                return '<span>Tap to log</span>';
              })()}
            </div>
            <div class="food-card-actions">
              ${count > 0 ? `<button type="button" class="icon-btn" data-dec-food="${food.id}" title="Undo last serving">−</button>` : ''}
              <button type="button" class="icon-btn" data-edit-food="${food.id}" title="Edit food">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const addCardHtml = `
      <button type="button" class="add-food-card" id="openBuilderBtn">
        <div class="add-food-plus">+</div>
        <div class="add-food-label">Add New Food</div>
      </button>
    `;

    grid.innerHTML = cardsHtml + addCardHtml;
    document.getElementById('openBuilderBtn').addEventListener('click', () => openBuilder(null));
  }

  grid.querySelectorAll('[data-log-food]').forEach(card => {
    card.addEventListener('click', ev => { if (!ev.target.closest('button')) openLogConfirm(card.dataset.logFood, 1); });
    card.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openLogConfirm(card.dataset.logFood, 1); } });
  });
  grid.querySelectorAll('[data-half-food]').forEach(btn => btn.addEventListener('click', ev => { ev.stopPropagation(); openLogConfirm(btn.dataset.halfFood, 0.5); }));
  grid.querySelectorAll('[data-dec-food]').forEach(btn => btn.addEventListener('click', ev => { ev.stopPropagation(); decFood(btn.dataset.decFood); }));
  grid.querySelectorAll('[data-edit-food]').forEach(btn => btn.addEventListener('click', ev => { ev.stopPropagation(); openBuilder(btn.dataset.editFood); }));
}

let pendingLogFoodId = null;
const lcBackdrop = document.getElementById('logConfirmBackdrop');
const lcQtyInput = document.getElementById('lcQtyInput');
const lcTimeInput = document.getElementById('lcTimeInput');

function updateLogConfirmPreview() {
  const f = store.state.foods.find(x => x.id === pendingLogFoodId);
  if (!f) return;
  const q = normalizeQty(lcQtyInput?.value) || 1;
  const tStr = (lcTimeInput?.value || nowTime()).trim();
  const fn = calcFoodNutrients(f);
  const cost = calcFoodCost(f) * q;
  const prevEl = document.getElementById('lcFoodPreview');
  if (prevEl) {
    prevEl.innerHTML = `
      <div class="lc-food-icon">${renderIcon(f.icon || '🍽️', 26)}</div>
      <div style="min-width:0;flex:1;">
        <div class="lc-food-name">${esc(f.name)}</div>
        <div class="lc-food-macros num">${fmtVal((fn.calories || 0) * q, 0)} kcal · ${fmtVal((fn.protein || 0) * q, 1)}g P${cost > 0 ? ` · ${fmtMoney(cost)}` : ''}</div>
      </div>
    `;
  }
  const promptEl = document.getElementById('lcPromptLine');
  if (promptEl) {
    const qtyTxt = q === 1 ? '' : `${fmtVal(q, 2)}× `;
    promptEl.innerHTML = `Log <strong>${qtyTxt}${esc(f.name)}</strong> at <strong>${esc(fmtTime12(tStr))}</strong>?`;
  }
  document.querySelectorAll('[data-lc-qty]').forEach(btn => {
    btn.classList.toggle('active', Math.abs(Number(btn.dataset.lcQty) - q) < 0.001);
  });
}

function closeLogConfirm() {
  pendingLogFoodId = null;
  if (lcBackdrop) lcBackdrop.classList.remove('open');
}

function openLogConfirm(foodId, defaultQty = 1) {
  const f = store.state.foods.find(x => x.id === foodId);
  if (!f) return;
  if (!lcBackdrop) { logFood(foodId, defaultQty); return; }
  pendingLogFoodId = foodId;
  if (lcQtyInput) lcQtyInput.value = String(defaultQty);
  if (lcTimeInput) lcTimeInput.value = nowTime();
  updateLogConfirmPreview();
  lcBackdrop.classList.add('open');
}

if (lcQtyInput) lcQtyInput.addEventListener('input', updateLogConfirmPreview);
if (lcTimeInput) lcTimeInput.addEventListener('input', updateLogConfirmPreview);
document.querySelectorAll('[data-lc-qty]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (lcQtyInput) lcQtyInput.value = btn.dataset.lcQty;
    updateLogConfirmPreview();
  });
});
document.getElementById('closeLogConfirmBtn')?.addEventListener('click', closeLogConfirm);
document.getElementById('cancelLogConfirmBtn')?.addEventListener('click', closeLogConfirm);
if (lcBackdrop) {
  lcBackdrop.addEventListener('click', ev => { if (ev.target === lcBackdrop) closeLogConfirm(); });
}
document.getElementById('confirmLogFoodBtn')?.addEventListener('click', () => {
  if (!pendingLogFoodId) return;
  const fid = pendingLogFoodId;
  const q = normalizeQty(lcQtyInput?.value) || 1;
  const tStr = (lcTimeInput?.value || nowTime()).trim();
  closeLogConfirm();
  logFood(fid, q, tStr);
});
document.addEventListener('keydown', ev => {
  if (!lcBackdrop || !lcBackdrop.classList.contains('open')) return;
  if (ev.key === 'Escape') closeLogConfirm();
});

export function logFood(foodId, qty = 1, customTime = null) {
  const f = store.state.foods.find(x => x.id === foodId);
  if (!f) return;
  const before = captureDayStatus(store.currentDate);
  const q = normalizeQty(qty) || 1;
  store.state.ui.logSectionOpen = true;
  const newEntry = {
    id: uid('ent'),
    foodId,
    qty: q,
    timestamp: customTime || nowTime(),
    snapshot: createEntrySnapshot(f)
  };
  ensureDay(store.currentDate).modules.nutrition.entries.push(newEntry);
  applyEntryPantryDelta(newEntry, q);
  saveState();
  diffDailyFlair(before, store.currentDate);
  store.render(false);
  toast(`Logged ${f.name}${q !== 1 ? ` (×${fmtVal(q, 2)})` : ''}`);
}
export function decFood(foodId) {
  const dk = store.currentDate;
  const list = ensureDay(dk).modules.nutrition.entries;
  let removed = null;
  let removedIdx = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].foodId === foodId) {
      removedIdx = i;
      removed = JSON.parse(JSON.stringify(list.splice(i, 1)[0]));
      break;
    }
  }
  if (!removed) return;
  const qty = normalizeQty(removed.qty) || 1;
  applyEntryPantryDelta(removed, -qty);
  saveState();
  store.render(false);
  const name = getEntryDisplay(removed).name;
  toast(`Removed ${name}`, {
    undoLabel: 'Undo',
    onUndo: () => {
      const targetList = ensureDay(dk).modules.nutrition.entries;
      if (targetList.some(e => e.id === removed.id)) return;
      const copy = JSON.parse(JSON.stringify(removed));
      targetList.splice(Math.min(removedIdx, targetList.length), 0, copy);
      applyEntryPantryDelta(copy, qty);
      saveState();
      store.render(false);
      toast(`Restored ${name}`);
    }
  });
}
export function removeEntry(entryId) {
  const dk = store.currentDate;
  const list = ensureDay(dk).modules.nutrition.entries;
  const idx = list.findIndex(e => e.id === entryId);
  if (idx < 0) return;
  const removed = JSON.parse(JSON.stringify(list.splice(idx, 1)[0]));
  const qty = normalizeQty(removed.qty) || 1;
  applyEntryPantryDelta(removed, -qty);
  saveState();
  store.render(false);
  const name = getEntryDisplay(removed).name;
  toast(`Removed ${name}`, {
    undoLabel: 'Undo',
    onUndo: () => {
      const targetList = ensureDay(dk).modules.nutrition.entries;
      if (targetList.some(e => e.id === removed.id)) return;
      const copy = JSON.parse(JSON.stringify(removed));
      targetList.splice(Math.min(idx, targetList.length), 0, copy);
      applyEntryPantryDelta(copy, qty);
      saveState();
      store.render(false);
      toast(`Restored ${name}`);
    }
  });
}
document.getElementById('clearDayBtn').addEventListener('click', () => {
  const dk = store.currentDate;
  openConfirm('Clear Logged Entries?', 'Removes all logged food entries for ' + fmtDateLabel(dk) + ' and refunds their ingredients to Pantry.', () => {
    const day = ensureDay(dk);
    const backup = JSON.parse(JSON.stringify(day.modules.nutrition.entries || []));
    if (backup.length === 0) return;
    for (const e of backup) {
      applyEntryPantryDelta(e, -(normalizeQty(e.qty) || 1));
    }
    day.modules.nutrition.entries = [];
    saveState();
    store.render(false);
    toast(`Cleared ${backup.length} entr${backup.length === 1 ? 'y' : 'ies'} & refunded pantry`, {
      undoLabel: 'Undo',
      onUndo: () => {
        const targetList = ensureDay(dk).modules.nutrition.entries;
        const existingIds = new Set(targetList.map(e => e.id));
        const restored = [];
        for (const e of backup) {
          if (!existingIds.has(e.id)) {
            const copy = JSON.parse(JSON.stringify(e));
            restored.push(copy);
            applyEntryPantryDelta(copy, normalizeQty(copy.qty) || 1);
          }
        }
        if (restored.length === 0) return;
        day.modules.nutrition.entries = [...restored, ...targetList];
        saveState();
        store.render(false);
        toast(`Restored ${restored.length} entr${restored.length === 1 ? 'y' : 'ies'}`);
      }
    });
  });
});

store.logFood = logFood;
