import {
  ALL_UNITS, NUTRIENTS, NUTRIENT_MAP, SCORED_NUTRIENTS, ICONS, MEAL_TYPES, ICON_PACKS, ICONIFY_FOOD_PREFIXES
} from './constants.js';
import {
  store, saveState, ensureDay, toDateKey, getLogicalTodayKey, getTimeOfDayMealTypes, parseDateKey, shiftDateKey, nowTime, parseLogicalMins, isLateNightTimestamp, fmtTime12, fmtDateLabel,
  uid, fmtVal, fmtMoney, esc, renderIcon, getCachedSvg, setCachedSvg, batchFetchSvgs, normalizeQty, emptyNutrients,
  defaultUnitsPerServing, getIngredient, getIngCostPerServing,
  calcItemServings, calcItemNutrients, calcFoodNutrients, calcFoodCost,
  createEntrySnapshot, getEntryDisplay, getEntryNutrients, getEntryCost,
  hasDayLogs, calcDayNutrients, getEffectiveTarget, evaluateStatus, countBioGoalsMet,
  applyEntryPantryDelta, getFoodPantryStatus,
  toast, openConfirm, captureDayStatus, diffDailyFlair
} from './store.js';

document.querySelectorAll('[data-food-subtab]').forEach(btn => {
  btn.addEventListener('click', () => {
    store.foodsSubTab = btn.dataset.foodSubtab;
    renderFoodsTab();
  });
});
document.getElementById('ingLibSearchInput').addEventListener('input', () => {
  if (store.activeTab === 'foods' && store.foodsSubTab === 'ingredients') renderIngredientsLibrary();
});
document.getElementById('ingLibAddBtn').addEventListener('click', () => openIngModal(null, 'library'));

function syncFoodsSubTabUI() {
  document.getElementById('savedFoodsCountPill').textContent = String(store.state.foods.length);
  document.getElementById('ingLibCountPill').textContent = String(store.state.ingredients.length);
  document.querySelectorAll('[data-food-subtab]').forEach(btn => {
    const on = btn.dataset.foodSubtab === store.foodsSubTab;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  });
  document.getElementById('foodsSubView').classList.toggle('hidden', store.foodsSubTab !== 'foods');
  document.getElementById('ingredientsSubView').classList.toggle('hidden', store.foodsSubTab !== 'ingredients');
}

const ING_SORT_LABELS = {
  'alpha-asc': 'A–Z',
  'used-desc': 'Used ↓',
  'used-asc':  'Used ↑',
  'cal-desc':  'Calories ↓',
  'cal-asc':   'Calories ↑',
  'pro-desc':  'Protein ↓',
  'cost-asc':  'Cost ↑',
  'cost-desc': 'Cost ↓',
  'recent':    'Recent'
};

function closeIngSortMenu() {
  const menu = document.getElementById('ingSortMenu');
  const btn = document.getElementById('ingSortBtn');
  if (menu) menu.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

const ingSortBtn = document.getElementById('ingSortBtn');
if (ingSortBtn) {
  ingSortBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    const menu = document.getElementById('ingSortMenu');
    if (!menu) return;
    const isOpen = !menu.classList.contains('hidden');
    menu.classList.toggle('hidden', isOpen);
    ev.currentTarget.setAttribute('aria-expanded', String(!isOpen));
  });
}
document.querySelectorAll('#ingSortMenu [data-ing-sort]').forEach(opt => {
  opt.addEventListener('click', ev => {
    ev.stopPropagation();
    store.state.ui.ingSort = opt.dataset.ingSort || 'alpha-asc';
    saveState();
    closeIngSortMenu();
    renderIngredientsLibrary();
  });
});
document.addEventListener('click', ev => {
  if (!ev.target.closest('#ingSortWrap')) closeIngSortMenu();
});

function renderIngredientsLibrary() {
  const grid = document.getElementById('ingLibGrid');
  const q = (document.getElementById('ingLibSearchInput').value || '').trim().toLowerCase();
  const ingSort = store.state.ui.ingSort || 'alpha-asc';
  const ingSortLbl = document.getElementById('ingSortLabel');
  if (ingSortLbl) ingSortLbl.textContent = ING_SORT_LABELS[ingSort] || 'A–Z';
  document.querySelectorAll('#ingSortMenu [data-ing-sort]').forEach(opt => {
    opt.classList.toggle('active', opt.dataset.ingSort === ingSort);
  });

  const usage = {};
  for (const f of store.state.foods) {
    const seen = new Set();
    for (const it of (f.items || [])) {
      if (!seen.has(it.ingId)) {
        seen.add(it.ingId);
        usage[it.ingId] = (usage[it.ingId] || 0) + 1;
      }
    }
  }

  const withIdx = store.state.ingredients
    .map((ing, idx) => ({ ing, idx }))
    .filter(({ ing }) => !q || ing.name.toLowerCase().includes(q));

  withIdx.sort((a, b) => {
    const ai = a.ing, bi = b.ing;
    if (ingSort === 'used-desc') return ((usage[bi.id] || 0) - (usage[ai.id] || 0)) || ai.name.localeCompare(bi.name);
    if (ingSort === 'used-asc')  return ((usage[ai.id] || 0) - (usage[bi.id] || 0)) || ai.name.localeCompare(bi.name);
    if (ingSort === 'cal-desc')  return ((Number(bi.nutrients?.calories) || 0) - (Number(ai.nutrients?.calories) || 0)) || ai.name.localeCompare(bi.name);
    if (ingSort === 'cal-asc')   return ((Number(ai.nutrients?.calories) || 0) - (Number(bi.nutrients?.calories) || 0)) || ai.name.localeCompare(bi.name);
    if (ingSort === 'pro-desc')  return ((Number(bi.nutrients?.protein) || 0) - (Number(ai.nutrients?.protein) || 0)) || ai.name.localeCompare(bi.name);
    if (ingSort === 'cost-asc')  return (getIngCostPerServing(ai) - getIngCostPerServing(bi)) || ai.name.localeCompare(bi.name);
    if (ingSort === 'cost-desc') return (getIngCostPerServing(bi) - getIngCostPerServing(ai)) || ai.name.localeCompare(bi.name);
    if (ingSort === 'recent')    return b.idx - a.idx;
    return ai.name.localeCompare(bi.name);
  });

  const matches = withIdx.map(x => x.ing);
  if (store.state.ingredients.length === 0) {
    grid.innerHTML = `<div class="inglib-empty">No ingredients saved yet. Click <strong>+ Add Ingredient</strong> to start your library.</div>`;
    return;
  }
  if (matches.length === 0) {
    grid.innerHTML = `<div class="inglib-empty">No ingredients match "${esc(q)}".</div>`;
    return;
  }

  grid.innerHTML = matches.map(ing => {
    const cps = getIngCostPerServing(ing);
    const usedCount = usage[ing.id] || 0;
    const units = Array.isArray(ing.allowedUnits) && ing.allowedUnits.length ? ing.allowedUnits : [ing.baseUnit];
    return `
      <div class="inglib-card">
        <div>
          <div class="inglib-card-head">
            <div style="min-width:0;">
              <div class="inglib-card-name">${esc(ing.name)}</div>
              <div class="inglib-card-serving num">Base serving: ${fmtVal(ing.baseAmt, 2)} ${esc(ing.baseUnit)}</div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;">
              <button type="button" class="icon-btn" style="width:29px;height:29px;" data-lib-dup="${ing.id}" title="Duplicate ingredient" aria-label="Duplicate ${esc(ing.name)}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </button>
              <button type="button" class="icon-btn" style="width:29px;height:29px;" data-lib-edit="${ing.id}" title="Edit ingredient" aria-label="Edit ${esc(ing.name)}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
              </button>
              <button type="button" class="icon-btn" style="width:29px;height:29px;color:#fda4af;" data-lib-del="${ing.id}" title="Delete ingredient" aria-label="Delete ${esc(ing.name)}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
              </button>
            </div>
          </div>
          <div class="inglib-meta num">
            <span class="inglib-chip kcal">${fmtVal(ing.nutrients?.calories || 0, 0)} kcal/serv</span>
            ${cps > 0 ? `<span class="inglib-chip cost">${fmtMoney(cps)}/serv</span>` : ''}
            <span class="inglib-chip used">${usedCount} ${usedCount === 1 ? 'food' : 'foods'}</span>
          </div>
        </div>
        <div class="inglib-card-foot">
          <span class="inglib-units" title="Allowed units: ${esc(units.join(', '))}">Units: ${esc(units.join(', '))}</span>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('[data-lib-dup]').forEach(btn =>
    btn.addEventListener('click', () => openIngModal(null, 'library', btn.dataset.libDup))
  );
  grid.querySelectorAll('[data-lib-edit]').forEach(btn =>
    btn.addEventListener('click', () => openIngModal(btn.dataset.libEdit, 'library'))
  );
  grid.querySelectorAll('[data-lib-del]').forEach(btn =>
    btn.addEventListener('click', () => confirmDeleteIngredient(btn.dataset.libDel))
  );
}

function confirmDeleteIngredient(id) {
  const ing = getIngredient(id);
  if (!ing) return;
  const affectedFoods = store.state.foods.filter(f => (f.items || []).some(it => it.ingId === id));
  const msg = affectedFoods.length > 0
    ? `Removes "${ing.name}" from your library and from ${affectedFoods.length} saved food${affectedFoods.length === 1 ? '' : 's'}. Past logged entries stay intact via snapshots.`
    : 'Removes this ingredient from your library. Past logged entries stay intact via snapshots.';
  openConfirm(`Delete "${ing.name}"?`, msg, () => {
    const ingIdx = store.state.ingredients.findIndex(i => i.id === id);
    if (ingIdx < 0) return;
    const ingSnapshot = JSON.parse(JSON.stringify(store.state.ingredients[ingIdx]));
    const affectedSnapshots = store.state.foods
      .filter(f => (f.items || []).some(it => it.ingId === id))
      .map(f => ({ id: f.id, items: JSON.parse(JSON.stringify(f.items || [])) }));
    const builderItemsSnap = JSON.parse(JSON.stringify(store.builderState.items || []));

    store.state.ingredients.splice(ingIdx, 1);
    store.state.foods = store.state.foods.map(f => ({
      ...f,
      items: (f.items || []).filter(it => it.ingId !== id)
    }));
    store.builderState.items = store.builderState.items.filter(it => it.ingId !== id);
    saveState();
    if (store.ingModalState.editIngId === id) closeIngModal();
    if (builderBackdrop.classList.contains('open')) { renderIngSearch(); renderSelectedIngs(); }
    store.render(false);
    const delMsg = affectedSnapshots.length > 0
      ? `Deleted "${ingSnapshot.name}" (updated ${affectedSnapshots.length} food${affectedSnapshots.length === 1 ? '' : 's'})`
      : `Deleted "${ingSnapshot.name}"`;
    toast(delMsg, {
      undoLabel: 'Undo',
      onUndo: () => {
        if (!store.state.ingredients.some(i => i.id === ingSnapshot.id)) {
          store.state.ingredients.splice(Math.min(ingIdx, store.state.ingredients.length), 0, JSON.parse(JSON.stringify(ingSnapshot)));
        }
        affectedSnapshots.forEach(snap => {
          const targetFood = store.state.foods.find(f => f.id === snap.id);
          if (targetFood) targetFood.items = JSON.parse(JSON.stringify(snap.items));
        });
        if (builderBackdrop.classList.contains('open')) {
          store.builderState.items = JSON.parse(JSON.stringify(builderItemsSnap));
          renderIngSearch();
          renderSelectedIngs();
        }
        saveState();
        store.render(false);
        toast(`Restored "${ingSnapshot.name}"`);
      }
    });
  });
}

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
    else cur.add(key);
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
    store.state.ui.foodRecOnly = !store.state.ui.foodRecOnly;
    saveState();
    renderFoodsTab();
  });
}

function getMealFilter() {
  return getActiveFoodFilters();
}

function getFoodQualityBadges(n) {
  const sod = Number(n?.sodium) || 0;
  const pot = Number(n?.potassium) || 0;
  const carbs = Number(n?.totalCarbs) || 0;
  const fib = Number(n?.fiber) || 0;
  const kna = (sod > 0 && pot >= 150) ? (pot / sod) : null;
  const knaPass = kna !== null && kna >= 1.5;
  const cf = (carbs >= 5 && fib >= 2) ? (carbs / fib) : null;
  const cfPass = cf !== null && cf <= 10;
  const pills = [];
  if (knaPass) pills.push(`<span class="food-ratio-pill kna" title="Electrolyte balance K:Na ${kna.toFixed(1)}× (≥1.5)">K:Na</span>`);
  if (cfPass) pills.push(`<span class="food-ratio-pill cf" title="Harvard Carb:Fiber ${cf.toFixed(1)}:1 (≤10:1)">C:F</span>`);
  return {
    kna, knaPass, cf, cfPass,
    pillsHtml: pills.length ? `<span class="food-ratio-pills">${pills.join('')}</span>` : ''
  };
}

const REC_MODES = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'goals',    label: 'Hit Goals' },
  { id: 'light',    label: 'Light / Low-Dmg' },
  { id: 'protein',  label: 'High Protein' },
  { id: 'pantry',   label: 'Pantry Ready' }
];

function shortNutrLabel(nu) {
  return nu.label
    .replace('Dietary ', '')
    .replace('Total ', '')
    .replace('Saturated ', 'Sat ')
    .replace('Added ', 'Add ');
}

function getRecommendedFoods(entries, activeFilters = [], recMode = 'balanced') {
  const totals = calcDayNutrients(store.currentDate);
  const hasLogs = hasDayLogs(store.currentDate);
  const calEff = getEffectiveTarget('calories');
  const calTarget = Number(calEff?.target) > 0 ? Number(calEff.target) : 2000;
  const calNow = Number(totals.calories) || 0;
  const calRem = calTarget - calNow;
  const isOverCal = calRem <= 0;

  if (store.state.foods.length === 0) {
    return {
      picks: [],
      todLabel: 'Recommended',
      contextSummary: 'Add a few saved foods first so NutriXP can rank your best options.',
      fallbackNote: '',
      reason: 'no-foods'
    };
  }

  // Count how many times each food was already eaten today (soft penalty, never hard-drop)
  const eatenCounts = {};
  for (const e of entries) {
    if (e.foodId) eatenCounts[e.foodId] = (eatenCounts[e.foodId] || 0) + (Number(e.qty) || 1);
  }

  // Collect unmet target nutrients (non-limit) & currently over-limit nutrients
  const unmet = [];
  const overLimits = [];
  for (const nu of SCORED_NUTRIENTS) {
    const t = getEffectiveTarget(nu.key);
    const cur = Number(totals[nu.key]) || 0;
    const st = evaluateStatus(cur, t, !!nu.isLimit, hasLogs);
    if (nu.isLimit) {
      if (t.max > 0 && cur > t.max) overLimits.push(shortNutrLabel(nu));
      continue;
    }
    if (!st.goalMet && t.target > 0) {
      unmet.push({
        nu,
        cur,
        gap: Math.max(0, t.target - cur),
        target: t.target,
        min: Number(t.min) || 0,
        belowMin: !st.minMet
      });
    }
  }

  const filters = Array.isArray(activeFilters)
    ? activeFilters.filter(k => k && k !== 'all')
    : (activeFilters && activeFilters !== 'all' ? [activeFilters] : []);
  const eatenFoodIds = new Set(Object.keys(eatenCounts));
  const tod = getTimeOfDayMealTypes();
  const mealSel = filters.filter(f => MEAL_FILTER_KEYS.includes(f));
  const isExplicitMeal = mealSel.length > 0;
  const activeMealTypes = isExplicitMeal ? mealSel : tod.types;
  const effectiveFilters = recMode === 'pantry' && !filters.includes('in-pantry')
    ? [...filters, 'in-pantry']
    : filters;

  // Determine candidate pool with guaranteed graceful fallback (never empty if foods exist)
  let pool = [...store.state.foods];
  let fallbackNote = '';
  if (effectiveFilters.length > 0) {
    const matching = pool.filter(f => matchesFoodFilters(f, effectiveFilters, eatenFoodIds));
    if (matching.length > 0) {
      pool = matching;
    } else {
      const fNames = effectiveFilters.map(k => MEAL_TYPES.find(m => m.id === k)?.label || (k === 'in-pantry' ? 'In Pantry' : k === 'not-eaten' ? "Haven't Eaten Today" : k)).join(' + ');
      fallbackNote = `No foods match "${fNames}" — showing best available across all saved foods`;
    }
  }

  const PRIORITY_W = { protein: 1.5, calories: 1.25, fiber: 1.3, potassium: 1.15, vitD: 1.1, iron: 1.1, calcium: 1.1 };
  const scored = [];

  for (const f of pool) {
    const fn = calcFoodNutrients(f);
    const cost = calcFoodCost(f);
    const qBadges = getFoodQualityBadges(fn);
    const pantry = getFoodPantryStatus(f);
    const stockReady = pantry.hasItems ? pantry.inStock : true;
    const fMeals = Array.isArray(f.mealTypes) ? f.mealTypes : [];
    const matchesTod = fMeals.length > 0 && fMeals.some(mt => activeMealTypes.includes(mt));
    const eatenQty = eatenCounts[f.id] || 0;
    const calAdd = Number(fn.calories) || 0;
    const proAdd = Number(fn.protein) || 0;

    let score = 0;
    const pros = [];
    const cons = [];
    let flipsToGoal = 0;
    let flipsToMin = 0;
    let limitHitCount = 0;
    let calOverage = false;

    // 1. Evaluate nutrient gap-filling & Daily XP bar flips
    const contributions = [];
    for (const u of unmet) {
      const add = Number(fn[u.nu.key]) || 0;
      if (add <= 0) continue;
      // Don't reward adding calories when already over calorie goal or in light mode
      if (u.nu.key === 'calories' && (isOverCal || recMode === 'light')) continue;
      const after = u.cur + add;
      const t = getEffectiveTarget(u.nu.key);
      const afterSt = evaluateStatus(after, t, false, true);
      const hitsGoal = afterSt.goalMet;
      const hitsMin = u.belowMin && afterSt.minMet;
      if (hitsGoal) flipsToGoal++;
      else if (hitsMin) flipsToMin++;

      const filled = Math.min(u.gap, add);
      const frac = filled / u.target;
      let w = (PRIORITY_W[u.nu.key] || 0.9) * (u.belowMin ? 1.35 : 1.0);
      if (recMode === 'goals') w *= 1.35;
      if (recMode === 'protein' && u.nu.key === 'protein') w *= 2.1;
      if (recMode === 'light') w *= 0.7;

      score += frac * w;
      if (hitsGoal) score += (recMode === 'goals' ? 0.55 : 0.25);
      else if (hitsMin) score += (recMode === 'goals' ? 0.35 : 0.16);

      if (frac >= 0.06 || hitsGoal || hitsMin) {
        const tag = hitsGoal ? ' (hits ★)' : (hitsMin ? ' (hits ✓)' : '');
        contributions.push({
          text: `+${fmtVal(add, u.nu.dec)}${u.nu.unit} ${shortNutrLabel(u.nu)}${tag}`,
          weight: frac * w + (hitsGoal ? 0.5 : hitsMin ? 0.3 : 0)
        });
      }
    }
    contributions.sort((a, b) => b.weight - a.weight);
    for (const c of contributions.slice(0, 3)) pros.push(c.text);

    // 2. Evaluate calorie impact (never hard-dropped!)
    const calAfter = calNow + calAdd;
    if (calAdd > 0 && calAfter > calTarget * 1.05) {
      calOverage = true;
      const overBy = Math.round(calAfter - calTarget);
      const calPenScale = recMode === 'light' ? 1.85 : (recMode === 'goals' ? 0.55 : 0.85);
      const excessFrac = Math.min(1.5, (isOverCal ? calAdd : overBy) / Math.max(400, calTarget * 0.4));
      score -= excessFrac * calPenScale;
      cons.push(isOverCal
        ? `+${Math.round(calAdd)} kcal (already over)`
        : `+${Math.round(calAdd)} kcal (+${overBy} over)`);
    } else if (calAdd > 0 && calAdd <= 260 && (isOverCal || calRem <= 400 || recMode === 'light')) {
      score += (recMode === 'light' ? 0.65 : 0.22);
      pros.push(`Light (${Math.round(calAdd)} kcal)`);
    }

    // 3. Evaluate max-limited nutrients (Sodium, Sat Fat, Added Sugar, etc.) — never hard-dropped!
    const limitCons = [];
    for (const nu of NUTRIENTS) {
      const t = getEffectiveTarget(nu.key);
      const add = Number(fn[nu.key]) || 0;
      if (add <= 0 || !(t.max > 0)) continue;
      const cur = Number(totals[nu.key]) || 0;
      const after = cur + add;
      const sLbl = shortNutrLabel(nu);
      if (after > t.max) {
        limitHitCount++;
        const addFrac = Math.min(1.5, add / t.max);
        const penMult = recMode === 'light' ? 1.55 : (recMode === 'goals' ? 0.65 : 0.95);
        score -= (0.28 + addFrac * 0.95) * penMult;
        limitCons.push({
          text: `+${fmtVal(add, nu.dec)}${nu.unit} ${sLbl} (${cur > t.max ? 'already over' : 'over max'})`,
          sev: addFrac + (cur > t.max ? 0.3 : 0.5)
        });
      } else if (nu.isLimit && after > t.max * 0.85 && add / t.max >= 0.12) {
        score -= 0.12;
        limitCons.push({
          text: `${sLbl} near max (${Math.round((after / t.max) * 100)}%)`,
          sev: 0.2
        });
      }
    }
    limitCons.sort((a, b) => b.sev - a.sev);
    for (const lc of limitCons.slice(0, 2)) cons.push(lc.text);

    // 4. Mode-specific bonuses & quality/budget/pantry/time/freshness signals
    const proCalRatio = calAdd > 0 ? (proAdd * 4) / calAdd : 0;
    if (recMode === 'protein') {
      score += (proAdd / 35) * 1.1 + proCalRatio * 0.8;
    }
    if (recMode === 'light') {
      if (calAdd > 0) score += Math.max(0, (380 - calAdd) / 380) * 0.85;
      if (limitHitCount === 0) score += 0.45;
    }

    if (proCalRatio >= 0.30 && proAdd >= 15 && pros.length < 4) {
      pros.push(`High protein (${Math.round(proCalRatio * 100)}% cal)`);
    }
    if (qBadges.knaPass) {
      score += 0.14;
      if (pros.length < 4) pros.push(`K:Na ${qBadges.kna.toFixed(1)}×`);
    }
    if (qBadges.cfPass) {
      score += 0.12;
      if (pros.length < 4) pros.push(`C:F ${qBadges.cf.toFixed(1)}:1`);
    }
    // Pantry readiness & repeat status first (most actionable drawbacks)
    if (stockReady) {
      score += (recMode === 'pantry' ? 0.65 : 0.20);
      if (pros.length < 2) pros.push(pantry.hasItems ? 'In pantry' : 'No pantry needed');
    } else {
      score -= (recMode === 'pantry' ? 0.85 : 0.28);
      if (cons.length < 4) {
        cons.push(`Missing ${pantry.missing[0] || 'items'}${pantry.missing.length > 1 ? ` +${pantry.missing.length - 1}` : ''}`);
      }
    }

    if (eatenQty > 0) {
      score -= (4.5 + eatenQty * 0.5);
      if (cons.length < 4) cons.push(`Already had today${eatenQty > 1 ? ` (×${fmtVal(eatenQty, 1)})` : ''}`);
    } else {
      score += 0.15;
    }

    // Cost & time-of-day soft preferences
    if (cost > 0 && cost <= 3.5) {
      score += 0.08;
      if (pros.length < 4) pros.push(`Budget ${fmtMoney(cost)}`);
    } else if (cost >= 9.0) {
      score -= 0.08;
      if (cons.length < 4) cons.push(`Pricier (${fmtMoney(cost)})`);
    }

    if (!isExplicitMeal) {
      if (matchesTod) {
        score += 0.36;
      } else if (fMeals.length === 0) {
        score += 0.12;
      } else {
        score -= 0.10;
        const tagLbl = fMeals.map(m => MEAL_TYPES.find(x => x.id === m)?.label || m).join('/');
        if (cons.length < 4) cons.push(`Tagged ${tagLbl}`);
      }
    }

    // Guarantee at least 1 helpful positive even when all daily goals are already met
    if (pros.length === 0) {
      if (limitHitCount === 0 && !calOverage) pros.push('Clean macros (no limits hit)');
      else if (proAdd >= 10) pros.push(`${fmtVal(proAdd, 0)}g Protein`);
      else if (calAdd > 0) pros.push(`${Math.round(calAdd)} kcal option`);
      else pros.push('Saved food ready to log');
    }

    // Classify fit tier for scannable badge
    let tier = 'good';
    let tierLabel = 'Good Fit';
    if (eatenQty > 0) {
      tier = 'tradeoff';
      tierLabel = 'Repeat';
    } else if (unmet.length === 0 || isOverCal) {
      if (limitHitCount === 0 && !calOverage) { tier = 'best'; tierLabel = 'Clean Pick'; }
      else if (limitHitCount === 0 && calAdd <= 300) { tier = 'light'; tierLabel = 'Least Damage'; }
      else { tier = 'tradeoff'; tierLabel = 'Trade-off'; }
    } else if (limitHitCount === 0 && !calOverage && (contributions.length > 0 || flipsToGoal > 0 || flipsToMin > 0)) {
      tier = 'best';
      tierLabel = 'Best Fit';
    } else if (limitHitCount > 0 || calOverage) {
      tier = 'tradeoff';
      tierLabel = 'Trade-off';
    }

    scored.push({
      food: f,
      n: fn,
      cost,
      qBadges,
      score,
      tier,
      tierLabel,
      flipsToGoal,
      flipsToMin,
      eatenQty,
      hasItems: pantry.hasItems,
      inStock: pantry.inStock,
      stockReady,
      missing: pantry.missing,
      pros: pros.slice(0, 4),
      cons: cons.slice(0, 4)
    });
  }

  // Always rank uneaten foods above repeats, then best -> worst by net score
  scored.sort((a, b) => (Number(a.eatenQty > 0) - Number(b.eatenQty > 0)) || (b.score - a.score) || (Number(b.stockReady) - Number(a.stockReady)) || a.food.name.localeCompare(b.food.name));

  // Build crisp live context summary for the banner
  const topNeeds = [...unmet]
    .sort((a, b) => (Number(b.belowMin) - Number(a.belowMin)) || ((PRIORITY_W[b.nu.key] || 0.9) - (PRIORITY_W[a.nu.key] || 0.9)))
    .filter(u => u.nu.key !== 'calories')
    .slice(0, 3)
    .map(u => shortNutrLabel(u.nu));

  const calPart = isOverCal
    ? `Over cal (+${Math.round(Math.abs(calRem))})`
    : `${Math.round(calRem).toLocaleString()} kcal left`;
  const needPart = topNeeds.length > 0
    ? `Needs ${topNeeds.join(', ')}`
    : 'All macro/micro goals met';
  const limitPart = overLimits.length > 0
    ? ` · Watch ${overLimits.slice(0, 2).join(', ')}`
    : '';

  return {
    picks: scored.slice(0, 5),
    todLabel: filters.length > 0 ? filters.map(k => MEAL_TYPES.find(m => m.id === k)?.label || (k === 'in-pantry' ? 'In Pantry' : k === 'not-eaten' ? 'Uneaten' : k)).join(' · ') : tod.label,
    contextSummary: `${calPart} · ${needPart}${limitPart}`,
    fallbackNote,
    reason: 'ok'
  };
}


export function renderFoodsTab() {
  syncFoodsSubTabUI();
  if (store.foodsSubTab === 'ingredients') {
    renderIngredientsLibrary();
    return;
  }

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
  const summaryPill = document.getElementById('logSummaryPill');
  const clearBtn = document.getElementById('clearDayBtn');
  if (summaryPill) summaryPill.classList.toggle('hidden', isEmpty);
  if (clearBtn) clearBtn.classList.toggle('hidden', isEmpty);

  if (isEmpty) {
    document.getElementById('todayLogRows').innerHTML =
      '<div class="log-empty-hint">Nothing logged yet — tap a food below or use + Quick Log for a one-off meal.</div>';
  } else {

    let totalKcal = 0, totalCost = 0;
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
            <span>${renderIcon(disp.icon, 18)}</span>
            <span style="font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(disp.name)}</span>
            ${e.isQuick ? '<span class="quick-badge">one-off</span>' : ''}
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
    document.querySelectorAll('[data-row-del]').forEach(btn => btn.addEventListener('click', () => removeEntry(btn.dataset.rowDel)));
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

  const activeFilters = getActiveFoodFilters();
  const mealLbl = document.getElementById('foodMealFilterLabel');
  if (mealLbl) mealLbl.textContent = formatFoodFilterLabel(activeFilters);
  const mealBtn = document.getElementById('foodMealFilterBtn');
  if (mealBtn) mealBtn.classList.toggle('is-filtered', activeFilters.length > 0);
  document.querySelectorAll('#foodMealFilterMenu .sort-opt').forEach(opt => {
    const k = opt.dataset.mealFilter;
    const on = k === 'all' ? activeFilters.length === 0 : activeFilters.includes(k);
    opt.classList.toggle('active', on);
    if (opt.getAttribute('role') === 'menuitemcheckbox') opt.setAttribute('aria-checked', String(on));
  });

  const recBanner = document.getElementById('recTimeBanner');
  const grid = document.getElementById('foodsGrid');
  grid.classList.toggle('rec-mode', recOnly);
  if (recOnly) {
    const recMode = store.state.ui.recMode || 'balanced';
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

    grid.innerHTML = picks.map(({ food, n, cost, qBadges, tier, tierLabel, flipsToGoal, flipsToMin, pros, cons, hasItems, inStock, stockReady, missing }, idx) => {
      const proSpan = `<span class="food-pro-pill">· ${fmtVal(n.protein || 0, 0)}g P</span>`;
      const priceSpan = cost > 0 ? `<span class="food-price-pill">· ${fmtMoney(cost)}</span>` : '';
      const stockTag = !hasItems
        ? '<span style="color:var(--text-dim);">No pantry needed</span>'
        : inStock
          ? '<span class="food-stock-ok">✓ In pantry</span>'
          : `<span class="food-stock-miss">Need ${esc(missing[0] || 'items')}${missing.length > 1 ? ` +${missing.length - 1}` : ''}</span>`;
      const flipParts = [];
      if (flipsToGoal > 0) flipParts.push(`+${flipsToGoal} ★`);
      if (flipsToMin > 0) flipParts.push(`+${flipsToMin} ✓`);
      const flipBadge = flipParts.length ? `<span class="rec-flip-pill num" title="Daily XP bars completed by 1 serving">${flipParts.join(' ')}</span>` : '';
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

/* ==================== ADD / EDIT INGREDIENT MODAL ==================== */
export const ingBackdrop = document.getElementById('ingModalBackdrop');
const imBaseUnitSel = document.getElementById('imBaseUnit');
imBaseUnitSel.innerHTML = ALL_UNITS.map(u => `<option value="${u}">${u}</option>`).join('');

function updateIngCostPreview() {
  const spc = Number(document.getElementById('imServingsPerCont').value) || 0;
  const cost = Number(document.getElementById('imContainerCost').value) || 0;
  const per = spc > 0 && cost >= 0 ? cost / spc : 0;
  document.getElementById('imCostPerServing').textContent = fmtMoney(per);
}
document.getElementById('imServingsPerCont').addEventListener('input', updateIngCostPreview);
document.getElementById('imContainerCost').addEventListener('input', updateIngCostPreview);

function buildNutrientInputs(containerId, list, existingValues) {
  document.getElementById(containerId).innerHTML = list.map(n => {
    const val = (existingValues && existingValues[n.key]) ? existingValues[n.key] : '';
    return `<div class="field"><label for="im_${n.key}">${n.label} (${n.unit})</label><input id="im_${n.key}" data-im-nutr="${n.key}" type="number" step="any" min="0" value="${val}" placeholder="0" /></div>`;
  }).join('');
}

function nextDuplicateName(baseName) {
  const stripped = baseName.replace(/\s*\(\d+\)$/, '').trim();
  const existingNames = new Set(store.state.ingredients.map(i => i.name.trim().toLowerCase()));
  let n = 2;
  while (existingNames.has(`${stripped} (${n})`.toLowerCase())) n++;
  return `${stripped} (${n})`;
}

function openIngModal(editIngId = null, source = 'builder', duplicateFromId = null) {
  const existing = editIngId ? getIngredient(editIngId) : null;
  const dupSrc = (!existing && duplicateFromId) ? getIngredient(duplicateFromId) : null;
  const seed = existing || dupSrc;
  store.ingModalState = {
    editIngId: existing ? existing.id : null,
    allowedUnits: seed ? [...seed.allowedUnits] : ['g'],
    unitsPerServing: seed ? { ...seed.unitsPerServing } : { g: 100 },
    storageLocation: (seed && ['pantry', 'fridge', 'freezer'].includes(seed.storageLocation)) ? seed.storageLocation : null,
    source
  };
  document.getElementById('ingModalTitle').textContent = existing ? 'Edit Ingredient' : (dupSrc ? 'Duplicate Ingredient' : 'Add Ingredient');
  document.getElementById('imName').value = existing ? existing.name : (dupSrc ? nextDuplicateName(dupSrc.name) : '');
  document.getElementById('imBaseAmt').value = seed ? seed.baseAmt : 1;
  imBaseUnitSel.value = seed ? seed.baseUnit : 'g';
  document.getElementById('imServingsPerCont').value = (seed && seed.servingsPerContainer) ? seed.servingsPerContainer : '';
  document.getElementById('imContainerCost').value = (seed && seed.containerCost !== null && seed.containerCost !== undefined) ? seed.containerCost : '';
  updateIngCostPreview();

  document.getElementById('deleteIngBtn').classList.toggle('hidden', !existing);
  document.getElementById('dupIngBtn').classList.toggle('hidden', !existing);
  document.getElementById('imAlsoFoodRow').classList.toggle('hidden', !!existing);
  document.getElementById('imAlsoSaveFood').checked = false;
  buildNutrientInputs('imGroupMacro', NUTRIENTS, seed ? seed.nutrients : null);
  syncIngStorageUI();
  syncBaseUnitIntoAllowed();
  ingBackdrop.classList.add('open');
  if (dupSrc) {
    const nameEl = document.getElementById('imName');
    nameEl.focus();
    nameEl.select();
  }
}
export function closeIngModal() { ingBackdrop.classList.remove('open'); }

function syncBaseUnitIntoAllowed() {
  const baseAmt = Math.max(0.001, Number(document.getElementById('imBaseAmt').value) || 1);
  const baseUnit = imBaseUnitSel.value;
  if (!store.ingModalState.allowedUnits.includes(baseUnit)) store.ingModalState.allowedUnits.unshift(baseUnit);
  store.ingModalState.unitsPerServing[baseUnit] = baseAmt;
  document.getElementById('imBasePreview').textContent = `${fmtVal(baseAmt, 2)} ${baseUnit}`;
  renderUnitChips();
  renderConvGrid();
}
function renderUnitChips() {
  const baseUnit = imBaseUnitSel.value;
  const wrap = document.getElementById('imUnitChips');
  wrap.innerHTML = ALL_UNITS.map(u => `<button type="button" class="unit-chip${store.ingModalState.allowedUnits.includes(u) ? ' active' : ''}" data-uchip="${u}">${u}${u === baseUnit ? ' ★' : ''}</button>`).join('');
  wrap.querySelectorAll('[data-uchip]').forEach(btn => {
    btn.addEventListener('click', () => {
      const u = btn.dataset.uchip;
      if (u === baseUnit) return;
      const idx = store.ingModalState.allowedUnits.indexOf(u);
      if (idx >= 0) store.ingModalState.allowedUnits.splice(idx, 1);
      else {
        store.ingModalState.allowedUnits.push(u);
        if (!store.ingModalState.unitsPerServing[u]) store.ingModalState.unitsPerServing[u] = defaultUnitsPerServing(Math.max(0.001, Number(document.getElementById('imBaseAmt').value) || 1), baseUnit, u);
      }
      renderUnitChips(); renderConvGrid();
    });
  });
}
function renderConvGrid() {
  const baseUnit = imBaseUnitSel.value;
  const extras = store.ingModalState.allowedUnits.filter(u => u !== baseUnit);
  document.getElementById('imConvWrap').classList.toggle('hidden', extras.length === 0);
  const grid = document.getElementById('imConvGrid');
  grid.innerHTML = extras.map(u => `<div class="conv-row"><input type="number" step="any" min="0.001" value="${store.ingModalState.unitsPerServing[u] ?? 1}" data-conv-unit="${u}" /><span><strong>${u}</strong> = 1 serving</span></div>`).join('');
  grid.querySelectorAll('[data-conv-unit]').forEach(inp => inp.addEventListener('input', () => { store.ingModalState.unitsPerServing[inp.dataset.convUnit] = Math.max(0.0001, Number(inp.value) || 1); }));
}

document.getElementById('imBaseAmt').addEventListener('input', syncBaseUnitIntoAllowed);
function syncIngStorageUI() {
  const cur = store.ingModalState?.storageLocation || null;
  document.querySelectorAll('#imStorageGroup [data-im-storage]').forEach(btn => {
    const on = btn.dataset.imStorage === cur;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}
document.querySelectorAll('#imStorageGroup [data-im-storage]').forEach(btn => {
  btn.addEventListener('click', () => {
    const val = btn.dataset.imStorage;
    store.ingModalState.storageLocation = (store.ingModalState.storageLocation === val) ? null : val;
    syncIngStorageUI();
  });
});

imBaseUnitSel.addEventListener('change', syncBaseUnitIntoAllowed);
document.getElementById('closeIngModalBtn').addEventListener('click', closeIngModal);
document.getElementById('cancelIngBtn').addEventListener('click', closeIngModal);
ingBackdrop.addEventListener('click', ev => { if (ev.target === ingBackdrop) closeIngModal(); });

document.getElementById('saveIngBtn').addEventListener('click', () => {
  const name = document.getElementById('imName').value.trim();
  if (!name) { toast('Enter an ingredient name'); document.getElementById('imName').focus(); return; }
  const baseAmt = Math.max(0.001, Number(document.getElementById('imBaseAmt').value) || 1);
  const baseUnit = imBaseUnitSel.value;
  store.ingModalState.unitsPerServing[baseUnit] = baseAmt;
  const spcVal = document.getElementById('imServingsPerCont').value;
  const costVal = document.getElementById('imContainerCost').value;
  const nutrients = emptyNutrients();
  document.querySelectorAll('[data-im-nutr]').forEach(inp => { const v = Number(inp.value); nutrients[inp.dataset.imNutr] = Number.isFinite(v) && v > 0 ? v : 0; });

  const existingIng = store.ingModalState.editIngId
    ? store.state.ingredients.find(i => i.id === store.ingModalState.editIngId)
    : null;
  const payload = {
    id: store.ingModalState.editIngId || uid('ing'),
    name, baseAmt, baseUnit,
    allowedUnits: [...new Set([baseUnit, ...(store.ingModalState.allowedUnits || [])])],
    unitsPerServing: { ...(store.ingModalState.unitsPerServing || {}) },
    servingsPerContainer: spcVal !== '' ? Math.max(0, Number(spcVal)) : null,
    containerCost: costVal !== '' ? Math.max(0, Number(costVal)) : null,
    storageLocation: store.ingModalState.storageLocation || null,
    pantryServings: existingIng && Number.isFinite(Number(existingIng.pantryServings)) ? Number(existingIng.pantryServings) : 0,
    pantryLowThreshold: existingIng && Number.isFinite(Number(existingIng.pantryLowThreshold)) ? Number(existingIng.pantryLowThreshold) : 2,
    nutrients
  };

  if (store.ingModalState.editIngId) {
    const idx = store.state.ingredients.findIndex(i => i.id === store.ingModalState.editIngId);
    if (idx >= 0) store.state.ingredients[idx] = payload;
    toast('Ingredient updated');
  } else {
    store.state.ingredients.unshift(payload);
    if (store.ingModalState.source === 'builder') {
      store.builderState.items.push({ id: uid('bi'), ingId: payload.id, amount: payload.baseAmt, unit: payload.baseUnit });
    }
    const alsoFood = document.getElementById('imAlsoSaveFood').checked;
    if (alsoFood) {
      store.state.foods.push({
        id: uid('food'),
        name: payload.name,
        icon: '🍽️',
        items: [{ id: uid('bi'), ingId: payload.id, amount: payload.baseAmt, unit: payload.baseUnit }]
      });
      toast(`Added "${name}" + Saved Food`);
    } else {
      toast(`Added "${name}"`);
    }
  }
  saveState();
  closeIngModal();
  if (builderBackdrop.classList.contains('open')) { renderIngSearch(); renderSelectedIngs(); }
  store.render(false);
});

document.getElementById('deleteIngBtn').addEventListener('click', () => {
  if (store.ingModalState.editIngId) confirmDeleteIngredient(store.ingModalState.editIngId);
});
document.getElementById('dupIngBtn').addEventListener('click', () => {
  if (store.ingModalState.editIngId) openIngModal(null, store.ingModalState.source, store.ingModalState.editIngId);
});

/* ==================== FOOD BUILDER MODAL ==================== */
export const builderBackdrop = document.getElementById('builderModalBackdrop');
function isDirectFood(food) {
  return !!food && (!Array.isArray(food.items) || food.items.length === 0) && (!!food.isDirect || !!food.directNutrients);
}

function openBuilder(foodId = null) {
  const existing = foodId ? store.state.foods.find(f => f.id === foodId) : null;
  if (existing && isDirectFood(existing)) {
    openQuickLogModal(existing.id);
    return;
  }
  store.builderState = { editFoodId: existing ? existing.id : null, name: existing ? existing.name : '', icon: existing ? (existing.icon || '🍽️') : '🍽️', mealTypes: existing && Array.isArray(existing.mealTypes) ? [...existing.mealTypes] : [], items: existing ? JSON.parse(JSON.stringify(existing.items || [])) : [] };
  document.getElementById('builderTitle').textContent = existing ? 'Edit Food' : 'Add New Food';
  document.getElementById('bName').value = store.builderState.name;
  document.getElementById('selectedEmojiDisplay').innerHTML = renderIcon(store.builderState.icon, 24);
  const iconSearchEl = document.getElementById('iconSearchInput');
  if (iconSearchEl) iconSearchEl.value = '';
  builderIconPack = 'emoji';
  document.getElementById('ingSearchInput').value = '';
  document.getElementById('deleteFoodBtn').classList.toggle('hidden', !existing);
  renderIconPacksBar('builderIconPacks', builderIconPack, packId => {
    builderIconPack = packId;
    if (iconSearchEl) iconSearchEl.value = '';
    renderIconPicker();
  });
  renderBuilderMealTypes(); renderIconPicker(); renderIngSearch(); renderSelectedIngs();
  builderBackdrop.classList.add('open');
}
export function closeBuilder() { builderBackdrop.classList.remove('open'); }
document.getElementById('closeBuilderBtn').addEventListener('click', closeBuilder);
document.getElementById('cancelBuilderBtn').addEventListener('click', closeBuilder);
document.getElementById('toggleCustomIngBtn').addEventListener('click', () => openIngModal(null, 'builder'));
builderBackdrop.addEventListener('click', ev => { if (ev.target === builderBackdrop) closeBuilder(); });

function renderBuilderMealTypes() {
  const wrap = document.getElementById('builderMealTypes');
  if (!wrap) return;
  const sel = new Set(store.builderState.mealTypes || []);
  wrap.innerHTML = MEAL_TYPES.map(m =>
    `<button type="button" class="meal-pill${sel.has(m.id) ? ' active' : ''}" data-bmeal="${m.id}">${m.label}</button>`
  ).join('');
  wrap.querySelectorAll('[data-bmeal]').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.bmeal;
    const cur = new Set(store.builderState.mealTypes || []);
    if (cur.has(id)) cur.delete(id); else cur.add(id);
    store.builderState.mealTypes = [...cur];
    renderBuilderMealTypes();
  }));
}

const collectionFoodCache = new Map();
const iconSearchCache = new Map();
let builderIconPack = 'emoji';
let builderIconTimer = null;
let qlIconPack = 'emoji';
let qlIconTimer = null;
let qlSelectedIcon = '🥡';
let qlEditFoodId = null;
let qlMealTypes = [];

const FOOD_CAT_RE = /food|drink|fruit|veg|meal|dish|kitchen|bake|cook|coffee|tea|beverage|sweet|candy|snack|bread|meat|fish|dairy/i;

async function fetchCollectionFoodIcons(prefix) {
  if (!prefix) return ICONS;
  if (collectionFoodCache.has(prefix)) return collectionFoodCache.get(prefix);
  try {
    const res = await fetch(`https://api.iconify.design/collection?prefix=${encodeURIComponent(prefix)}`);
    if (!res.ok) return [];
    const data = await res.json();
    const names = [];
    const seen = new Set();
    const cats = data.categories || {};
    for (const [catName, list] of Object.entries(cats)) {
      if (FOOD_CAT_RE.test(catName) && Array.isArray(list)) {
        for (const n of list) {
          if (!seen.has(n)) { seen.add(n); names.push(n); }
        }
      }
    }
    if (!names.length && Array.isArray(data.uncategorized)) {
      for (const n of data.uncategorized.slice(0, 120)) {
        if (!seen.has(n)) { seen.add(n); names.push(n); }
      }
    }
    const ids = names.map(n => `svg:${prefix}:${n}`);
    if (ids.length) collectionFoodCache.set(prefix, ids);
    return ids;
  } catch (_) {
    return [];
  }
}

async function searchOpenSourceIcons(query, activePrefix = null, limit = 72) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const cacheKey = `${activePrefix || 'all'}|${q}|${limit}`;
  if (iconSearchCache.has(cacheKey)) return iconSearchCache.get(cacheKey);

  const seen = new Set();
  const out = [];
  // 1. Instant filter across any already-loaded open-source food collections
  for (const [pref, list] of collectionFoodCache.entries()) {
    if (activePrefix && pref !== activePrefix) continue;
    for (const id of list) {
      if (id.toLowerCase().includes(q) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  // 2. Single clean Iconify search request across open-source food icon sets
  try {
    const prefixes = activePrefix || ICONIFY_FOOD_PREFIXES;
    const url = `https://api.iconify.design/search?query=${encodeURIComponent(q)}&prefixes=${encodeURIComponent(prefixes)}&limit=${limit}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      for (const id of (data.icons || [])) {
        const val = `svg:${id}`;
        if (!seen.has(val)) { seen.add(val); out.push(val); }
      }
    }
  } catch (_) {}

  const sliced = out.slice(0, limit);
  if (sliced.length) iconSearchCache.set(cacheKey, sliced);
  return sliced;
}

function renderIconPacksBar(containerId, activeId, onPick) {
  const bar = document.getElementById(containerId);
  if (!bar) return;
  bar.innerHTML = ICON_PACKS.map(pk =>
    `<button type="button" class="icon-pack-pill${pk.id === activeId ? ' active' : ''}" data-pack="${pk.id}">${pk.label}</button>`
  ).join('');
  bar.querySelectorAll('[data-pack]').forEach(btn => btn.addEventListener('click', () => {
    onPick(btn.dataset.pack);
    renderIconPacksBar(containerId, btn.dataset.pack, onPick);
  }));
}

async function renderSvgGrid(box, items, selectedVal, onSelect, size = 22) {
  if (!box) return;
  const svgIds = items.filter(ic => ic.startsWith('svg:'));
  if (svgIds.length) {
    await batchFetchSvgs(svgIds, false);
  }
  // Only render emojis + SVGs whose inline body actually loaded (zero broken images!)
  const valid = items.filter(ic => !ic.startsWith('svg:') || !!getCachedSvg(ic.slice(4)));
  if (!valid.length) {
    box.innerHTML = '<div style="grid-column:1/-1;padding:12px;text-align:center;font-size:11.5px;color:var(--text-dim);">No icons found — try another food keyword (e.g. salmon, oats, avocado, steak, taco)</div>';
    return;
  }
  box.innerHTML = valid.map(ic =>
    `<button type="button" class="emoji-opt${selectedVal === ic ? ' selected' : ''}" data-ic="${esc(ic)}" title="${esc(ic.startsWith('svg:') ? ic.slice(4) : ic)}">${renderIcon(ic, size)}</button>`
  ).join('');
  box.querySelectorAll('.emoji-opt').forEach(btn => btn.addEventListener('click', () => {
    const val = btn.dataset.ic;
    if (val.startsWith('svg:')) {
      const entry = getCachedSvg(val.slice(4));
      if (entry) setCachedSvg(val.slice(4), entry, true); // persist picked SVG offline!
    }
    onSelect(val);
  }));
}

async function renderIconPicker() {
  const box = document.getElementById('iconPicker');
  if (!box) return;
  const q = (document.getElementById('iconSearchInput')?.value || '').trim();
  const pickHandler = val => {
    store.builderState.icon = val;
    document.getElementById('selectedEmojiDisplay').innerHTML = renderIcon(val, 24);
    box.querySelectorAll('.emoji-opt').forEach(b => b.classList.toggle('selected', b.dataset.ic === val));
  };
  const pack = ICON_PACKS.find(pk => pk.id === builderIconPack) || ICON_PACKS[0];
  if (q) {
    box.innerHTML = '<div style="grid-column:1/-1;padding:12px;text-align:center;font-size:11.5px;color:var(--text-dim);">Searching open-source food icons...</div>';
    const svgs = await searchOpenSourceIcons(q, pack.prefix, 72);
    await renderSvgGrid(box, svgs, store.builderState.icon, pickHandler, 22);
    return;
  }
  if (!pack.prefix) {
    await renderSvgGrid(box, ICONS, store.builderState.icon, pickHandler, 20);
    return;
  }
  box.innerHTML = `<div style="grid-column:1/-1;padding:12px;text-align:center;font-size:11.5px;color:var(--text-dim);">Loading all ${esc(pack.label)} food icons...</div>`;
  const allPack = await fetchCollectionFoodIcons(pack.prefix);
  await renderSvgGrid(box, allPack.slice(0, 120), store.builderState.icon, pickHandler, 22);
}

const iconSearchInp = document.getElementById('iconSearchInput');
if (iconSearchInp) {
  iconSearchInp.addEventListener('input', () => {
    if (builderIconTimer) clearTimeout(builderIconTimer);
    builderIconTimer = setTimeout(() => renderIconPicker(), 220);
  });
}

function renderIngSearch() {
  const q = document.getElementById('ingSearchInput').value.trim().toLowerCase();
  const res = document.getElementById('ingSearchResults');
  if (store.state.ingredients.length === 0) {
    res.innerHTML = `<div style="padding:14px;font-size:12px;color:var(--text-dim);text-align:center;">Your ingredient library is empty. Click <strong>+ Add Ingredient</strong> above.</div>`;
    return;
  }
  const matches = store.state.ingredients.filter(ing => !q || ing.name.toLowerCase().includes(q));
  if (matches.length === 0) {
    res.innerHTML = `<div style="padding:12px;font-size:12px;color:var(--text-dim);text-align:center;">No match — click <strong>+ Add Ingredient</strong> above.</div>`;
    return;
  }
  res.innerHTML = matches.map(ing => {
    const cps = getIngCostPerServing(ing);
    const costStr = cps > 0 ? ` · ${fmtMoney(cps)}/serv` : '';
    return `
      <div class="ing-lib-card">
        <button type="button" class="ing-lib-pick" data-pick-ing="${ing.id}">
          <div class="ing-lib-name" style="font-weight:650;">${esc(ing.name)}</div>
          <div class="ing-result-cat">${fmtVal(ing.baseAmt, 2)} ${esc(ing.baseUnit)} · ${fmtVal(ing.nutrients.calories, 0)} kcal${costStr} · Units: ${ing.allowedUnits.join(', ')}</div>
        </button>
        <button type="button" class="icon-btn" style="width:28px;height:28px;" data-edit-ing="${ing.id}" title="Edit ingredient">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
      </div>
    `;
  }).join('');
  res.querySelectorAll('[data-pick-ing]').forEach(btn => btn.addEventListener('click', () => {
    const ing = getIngredient(btn.dataset.pickIng);
    if (!ing) return;
    store.builderState.items.push({ id: uid('bi'), ingId: ing.id, amount: ing.baseAmt, unit: ing.baseUnit });
    renderSelectedIngs();
  }));
  res.querySelectorAll('[data-edit-ing]').forEach(btn => btn.addEventListener('click', () => openIngModal(btn.dataset.editIng, 'builder')));
}
document.getElementById('ingSearchInput').addEventListener('input', renderIngSearch);

function renderSelectedIngs() {
  const wrap = document.getElementById('selectedIngs');
  document.getElementById('ingCountLabel').textContent = `${store.builderState.items.length} ${store.builderState.items.length === 1 ? 'item' : 'items'}`;
  if (store.builderState.items.length === 0) {
    wrap.innerHTML = `<div style="padding:14px;text-align:center;font-size:12px;color:var(--text-dim);border:1px dashed var(--border);border-radius:var(--r-sm);">Add ingredients above to build your food.</div>`;
  } else {
    wrap.innerHTML = store.builderState.items.map(it => {
      const ing = getIngredient(it.ingId);
      const units = ing && Array.isArray(ing.allowedUnits) && ing.allowedUnits.length ? ing.allowedUnits : [it.unit || 'serving'];
      if (!units.includes(it.unit)) it.unit = units[0];
      const n = calcItemNutrients(ing, it.amount, it.unit);
      return `
        <div class="sel-ing-row" data-bi="${it.id}">
          <div class="sel-ing-name">${esc(ing ? ing.name : 'Removed')}</div>
          <input type="number" step="any" min="0" value="${it.amount}" data-bi-amt="${it.id}" />
          <select data-bi-unit="${it.id}">${units.map(u => `<option value="${esc(u)}"${it.unit === u ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select>
          <div class="sel-ing-kcal num">${fmtVal(n.calories, 0)} kcal</div>
          <button type="button" class="stamp-del" data-bi-del="${it.id}" style="font-size:16px;">×</button>
        </div>
      `;
    }).join('');
    wrap.querySelectorAll('[data-bi-amt]').forEach(inp => inp.addEventListener('input', () => {
      const item = store.builderState.items.find(x => x.id === inp.dataset.biAmt);
      if (item) {
        item.amount = Math.max(0, Number(inp.value) || 0);
        inp.closest('.sel-ing-row').querySelector('.sel-ing-kcal').textContent = `${fmtVal(calcItemNutrients(getIngredient(item.ingId), item.amount, item.unit).calories, 0)} kcal`;
        updateLivePreview();
      }
    }));
    wrap.querySelectorAll('[data-bi-unit]').forEach(sel => sel.addEventListener('change', () => {
      const item = store.builderState.items.find(x => x.id === sel.dataset.biUnit);
      if (item) { item.unit = sel.value; renderSelectedIngs(); }
    }));
    wrap.querySelectorAll('[data-bi-del]').forEach(btn => btn.addEventListener('click', () => {
      store.builderState.items = store.builderState.items.filter(x => x.id !== btn.dataset.biDel);
      renderSelectedIngs();
    }));
  }
  updateLivePreview();
}

function updateLivePreview() {
  const n = calcFoodNutrients({ items: store.builderState.items });
  const cost = calcFoodCost({ items: store.builderState.items });
  document.getElementById('lpCal').textContent = `${fmtVal(n.calories, 0)} kcal`;
  document.getElementById('lpCost').textContent = fmtMoney(cost);
  document.getElementById('lpPro').textContent = `${fmtVal(n.protein, 1)}g`;
  document.getElementById('lpCarb').textContent = `${fmtVal(n.totalCarbs, 1)}g`;
  document.getElementById('lpFat').textContent = `${fmtVal(n.totalFat, 1)}g`;
  document.getElementById('lpMicros').innerHTML = [
    `Fiber ${fmtVal(n.fiber,1)}g`, `Sugar ${fmtVal(n.totalSugars,1)}g`, `SatFat ${fmtVal(n.satFat,1)}g`,
    `Na ${fmtVal(n.sodium,0)}mg`, `K ${fmtVal(n.potassium,0)}mg`, `Ca ${fmtVal(n.calcium,0)}mg`,
    `Fe ${fmtVal(n.iron,1)}mg`, `VitD ${fmtVal(n.vitD,1)}mcg`
  ].map(s => `<span>${s}</span>`).join('');
}

document.getElementById('saveFoodBtn').addEventListener('click', () => {
  const name = document.getElementById('bName').value.trim();
  if (!name) { toast('Please name your food'); return; }
  if (store.builderState.items.length === 0) { toast('Add at least one ingredient'); return; }
  const payload = { id: store.builderState.editFoodId || uid('food'), name, icon: store.builderState.icon, mealTypes: [...(store.builderState.mealTypes || [])], items: JSON.parse(JSON.stringify(store.builderState.items)) };
  if (store.builderState.editFoodId) {
    const idx = store.state.foods.findIndex(f => f.id === store.builderState.editFoodId);
    if (idx >= 0) store.state.foods[idx] = payload;
    toast('Food updated');
  } else {
    store.state.foods.push(payload);
    toast('Food saved');
  }
  saveState(); closeBuilder(); store.render(false);
});

document.getElementById('deleteFoodBtn').addEventListener('click', () => {
  const id = store.builderState.editFoodId;
  const f = store.state.foods.find(x => x.id === id);
  if (!f) return;
  openConfirm(`Delete "${f.name}"?`, 'Removes this food from your list. Past logged entries remain intact via snapshots.', () => {
    const delIdx = store.state.foods.findIndex(x => x.id === id);
    if (delIdx < 0) return;
    const foodSnapshot = JSON.parse(JSON.stringify(store.state.foods[delIdx]));
    store.state.foods.splice(delIdx, 1);
    saveState();
    closeBuilder();
    store.render(false);
    toast(`Deleted "${foodSnapshot.name}"`, {
      undoLabel: 'Undo',
      onUndo: () => {
        if (!store.state.foods.some(x => x.id === foodSnapshot.id)) {
          store.state.foods.splice(Math.min(delIdx, store.state.foods.length), 0, JSON.parse(JSON.stringify(foodSnapshot)));
        }
        saveState();
        store.render(false);
        toast(`Restored "${foodSnapshot.name}"`);
      }
    });
  });
});

/* ==================== ONE-OFF QUICK LOG MODAL ==================== */
export const quickLogBackdrop = document.getElementById('quickLogModalBackdrop');
const QUICK_PRIMARY_KEYS = new Set(['calories', 'protein', 'totalCarbs', 'totalFat']);
async function renderQuickLogIcons() {
  const box = document.getElementById('qlIconPicker');
  if (!box) return;
  const q = (document.getElementById('qlIconSearchInput')?.value || '').trim();
  const pickHandler = val => {
    qlSelectedIcon = val;
    const disp = document.getElementById('qlIconDisplay');
    if (disp) disp.innerHTML = renderIcon(val, 22);
    const inp = document.getElementById('qlIcon');
    if (inp) inp.value = val;
    box.querySelectorAll('.emoji-opt').forEach(b => b.classList.toggle('selected', b.dataset.ic === val));
  };
  const pack = ICON_PACKS.find(pk => pk.id === qlIconPack) || ICON_PACKS[0];
  if (q) {
    box.innerHTML = '<div style="grid-column:1/-1;padding:10px;text-align:center;font-size:11.5px;color:var(--text-dim);">Searching open-source food icons...</div>';
    const svgs = await searchOpenSourceIcons(q, pack.prefix, 60);
    await renderSvgGrid(box, svgs, qlSelectedIcon, pickHandler, 20);
    return;
  }
  if (!pack.prefix) {
    await renderSvgGrid(box, ICONS, qlSelectedIcon, pickHandler, 19);
    return;
  }
  box.innerHTML = `<div style="grid-column:1/-1;padding:10px;text-align:center;font-size:11.5px;color:var(--text-dim);">Loading all ${esc(pack.label)} food icons...</div>`;
  const allPack = await fetchCollectionFoodIcons(pack.prefix);
  await renderSvgGrid(box, allPack.slice(0, 90), qlSelectedIcon, pickHandler, 20);
}
const qlIconSearchInp = document.getElementById('qlIconSearchInput');
if (qlIconSearchInp) {
  qlIconSearchInp.addEventListener('input', () => {
    if (qlIconTimer) clearTimeout(qlIconTimer);
    qlIconTimer = setTimeout(() => renderQuickLogIcons(), 220);
  });
}
function renderQuickLogMealTypes() {
  const wrap = document.getElementById('qlMealTypes');
  if (!wrap) return;
  const sel = new Set(qlMealTypes || []);
  wrap.innerHTML = MEAL_TYPES.map(m =>
    `<button type="button" class="meal-pill${sel.has(m.id) ? ' active' : ''}" data-ql-meal="${m.id}">${m.label}</button>`
  ).join('');
  wrap.querySelectorAll('[data-ql-meal]').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.qlMeal;
    const cur = new Set(qlMealTypes || []);
    if (cur.has(id)) cur.delete(id); else cur.add(id);
    qlMealTypes = [...cur];
    renderQuickLogMealTypes();
  }));
}

function syncQuickLogSaveUI() {
  const isEdit = !!qlEditFoodId;
  const saveChk = document.getElementById('qlSaveAsFood');
  const saveOn = isEdit || !!(saveChk && saveChk.checked);
  const mealWrap = document.getElementById('qlMealTypesWrap');
  if (mealWrap) mealWrap.classList.toggle('hidden', !saveOn);
  const saveRow = document.getElementById('qlSaveFoodRow');
  if (saveRow) saveRow.classList.toggle('hidden', isEdit);
  const timeField = document.getElementById('qlTimeField');
  if (timeField) timeField.classList.toggle('hidden', isEdit);
  const delBtn = document.getElementById('deleteDirectFoodBtn');
  if (delBtn) delBtn.classList.toggle('hidden', !isEdit);
  const btn = document.getElementById('saveQuickLogBtn');
  if (btn) btn.textContent = isEdit ? 'Save Changes' : (saveOn ? 'Log & Save Food' : 'Log Entry');
}

const qlSaveChkEl = document.getElementById('qlSaveAsFood');
if (qlSaveChkEl) qlSaveChkEl.addEventListener('change', syncQuickLogSaveUI);

function openQuickLogModal(editFoodId = null) {
  const existing = (typeof editFoodId === 'string' && editFoodId)
    ? store.state.foods.find(f => f.id === editFoodId)
    : null;
  qlEditFoodId = existing ? existing.id : null;
  qlMealTypes = existing && Array.isArray(existing.mealTypes) ? [...existing.mealTypes] : [];

  const titleEl = document.getElementById('quickLogTitle');
  if (titleEl) titleEl.textContent = existing ? 'Edit Non-Ingredient Food' : 'Quick Log';
  const subEl = document.getElementById('qlSubtitle');
  if (subEl) {
    subEl.textContent = existing
      ? 'Update macros, micronutrients, cost, or meal tags for this standalone food. All fields are optional.'
      : 'Log a one-off meal, or check below to save it as a permanent non-ingredient food (snacks, restaurant meals). All cost & nutrient fields are optional.';
  }

  document.getElementById('qlName').value = existing ? existing.name : '';
  qlSelectedIcon = existing ? (existing.icon || '🥡') : '🥡';
  qlIconPack = 'emoji';
  const qlInp = document.getElementById('qlIcon');
  if (qlInp) qlInp.value = qlSelectedIcon;
  const qlDisp = document.getElementById('qlIconDisplay');
  if (qlDisp) qlDisp.innerHTML = renderIcon(qlSelectedIcon, 22);
  const qlSearch = document.getElementById('qlIconSearchInput');
  if (qlSearch) qlSearch.value = '';
  renderIconPacksBar('qlIconPacks', qlIconPack, packId => {
    qlIconPack = packId;
    if (qlSearch) qlSearch.value = '';
    renderQuickLogIcons();
  });
  renderQuickLogIcons();

  const existingN = existing ? calcFoodNutrients(existing) : null;
  const existingCost = existing ? calcFoodCost(existing) : 0;
  document.getElementById('qlTime').value = nowTime();
  document.getElementById('qlCost').value = existing && existingCost > 0 ? String(existingCost) : '';
  document.getElementById('qlCal').value = existingN && existingN.calories > 0 ? String(existingN.calories) : '';
  document.getElementById('qlPro').value = existingN && existingN.protein > 0 ? String(existingN.protein) : '';
  document.getElementById('qlCarb').value = existingN && existingN.totalCarbs > 0 ? String(existingN.totalCarbs) : '';
  document.getElementById('qlFat').value = existingN && existingN.totalFat > 0 ? String(existingN.totalFat) : '';

  document.getElementById('qlExtraNutr').innerHTML = NUTRIENTS
    .filter(n => !QUICK_PRIMARY_KEYS.has(n.key))
    .map(n => {
      const val = existingN && existingN[n.key] > 0 ? existingN[n.key] : '';
      return `<div class="field"><label for="ql_${n.key}">${n.label} (${n.unit})</label><input id="ql_${n.key}" data-ql-nutr="${n.key}" type="number" step="any" min="0" placeholder="0" value="${val}" /></div>`;
    })
    .join('');

  if (qlSaveChkEl) qlSaveChkEl.checked = false;
  renderQuickLogMealTypes();
  syncQuickLogSaveUI();
  quickLogBackdrop.classList.add('open');
  document.getElementById('qlName').focus();
}
export function closeQuickLogModal() {
  qlEditFoodId = null;
  quickLogBackdrop.classList.remove('open');
}
document.getElementById('openQuickLogBtn').addEventListener('click', () => openQuickLogModal(null));
document.getElementById('closeQuickLogBtn').addEventListener('click', closeQuickLogModal);
document.getElementById('cancelQuickLogBtn').addEventListener('click', closeQuickLogModal);
quickLogBackdrop.addEventListener('click', ev => { if (ev.target === quickLogBackdrop) closeQuickLogModal(); });

const delDirectBtn = document.getElementById('deleteDirectFoodBtn');
if (delDirectBtn) {
  delDirectBtn.addEventListener('click', () => {
    const id = qlEditFoodId;
    const f = store.state.foods.find(x => x.id === id);
    if (!f) return;
    openConfirm(`Delete "${f.name}"?`, 'Removes this food from your list. Past logged entries remain intact via snapshots.', () => {
      const delIdx = store.state.foods.findIndex(x => x.id === id);
      if (delIdx < 0) return;
      const foodSnapshot = JSON.parse(JSON.stringify(store.state.foods[delIdx]));
      store.state.foods.splice(delIdx, 1);
      saveState();
      closeQuickLogModal();
      store.render(false);
      toast(`Deleted "${foodSnapshot.name}"`, {
        undoLabel: 'Undo',
        onUndo: () => {
          if (!store.state.foods.some(x => x.id === foodSnapshot.id)) {
            store.state.foods.splice(Math.min(delIdx, store.state.foods.length), 0, JSON.parse(JSON.stringify(foodSnapshot)));
          }
          saveState();
          store.render(false);
          toast(`Restored "${foodSnapshot.name}"`);
        }
      });
    });
  });
}

document.getElementById('saveQuickLogBtn').addEventListener('click', () => {
  const name = document.getElementById('qlName').value.trim();
  if (!name) { toast('Enter a meal name'); document.getElementById('qlName').focus(); return; }
  const icon = (document.getElementById('qlIcon').value || '').trim() || '🥡';
  const timestamp = document.getElementById('qlTime').value || nowTime();
  const cost = Math.max(0, Number(document.getElementById('qlCost').value) || 0);
  const nutrients = emptyNutrients();
  nutrients.calories = Math.max(0, Number(document.getElementById('qlCal').value) || 0);
  nutrients.protein = Math.max(0, Number(document.getElementById('qlPro').value) || 0);
  nutrients.totalCarbs = Math.max(0, Number(document.getElementById('qlCarb').value) || 0);
  nutrients.totalFat = Math.max(0, Number(document.getElementById('qlFat').value) || 0);
  document.querySelectorAll('[data-ql-nutr]').forEach(inp => {
    const v = Number(inp.value);
    if (Number.isFinite(v) && v > 0) nutrients[inp.dataset.qlNutr] = v;
  });

  // Case 1: Editing an existing non-ingredient saved food
  if (qlEditFoodId) {
    const idx = store.state.foods.findIndex(f => f.id === qlEditFoodId);
    if (idx >= 0) {
      store.state.foods[idx] = {
        id: qlEditFoodId,
        name,
        icon,
        isDirect: true,
        mealTypes: [...(qlMealTypes || [])],
        items: [],
        directNutrients: nutrients,
        directCost: cost
      };
    }
    saveState();
    closeQuickLogModal();
    store.render(false);
    toast(`Updated "${name}"`);
    return;
  }

  // Case 2: New Quick Log — optionally also save as a permanent non-ingredient food
  const saveAsFood = !!(qlSaveChkEl && qlSaveChkEl.checked);
  let savedFood = null;
  if (saveAsFood) {
    savedFood = {
      id: uid('food'),
      name,
      icon,
      isDirect: true,
      mealTypes: [...(qlMealTypes || [])],
      items: [],
      directNutrients: nutrients,
      directCost: cost
    };
    store.state.foods.push(savedFood);
  }

  const before = captureDayStatus(store.currentDate);
  store.state.ui.logSectionOpen = true;
  ensureDay(store.currentDate).modules.nutrition.entries.push({
    id: uid('ent'),
    foodId: savedFood ? savedFood.id : null,
    isQuick: !savedFood,
    qty: 1,
    timestamp,
    snapshot: { name, icon, nutrients, cost }
  });
  saveState();
  diffDailyFlair(before, store.currentDate);
  closeQuickLogModal();
  store.render(false);
  toast(savedFood ? `Logged & saved "${name}"` : `Quick-logged "${name}"`);
});

store.logFood = logFood;
