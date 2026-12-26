import {
  STORAGE_KEY, ALL_UNITS, WEIGHT_TO_G, VOL_TO_ML,
  NUTRIENTS, NUTRIENT_MAP, SCORED_NUTRIENTS
} from './constants.js';

const nowD = new Date();

export const store = {
  state: null,
  currentDate: null,
  activeTab: 'profile',
  foodsSubTab: 'foods',
  trendsSubTab: 'food',
  wtChartRange: 90,
  recapMode: 'week',
  spendYear: nowD.getFullYear(),
  spendMonth: nowD.getMonth(),
  builderState: { editFoodId: null, name: '', icon: '🍽️', items: [] },
  ingModalState: { editIngId: null, allowedUnits: ['g'], unitsPerServing: { g: 100 }, source: 'builder' },
  pendingDailyFlair: { date: null, hit: new Set(), over: new Set() },
  activeDailyReveal: { hit: new Set(), over: new Set() },
  revealClearTimer: null,
  // Registered by app.js & feature modules to keep module graph strictly acyclic
  render: () => {},
  logFood: () => {},
  syncProfileInputs: () => {}
};

let memoryFallback = null;
export function defaultTargets() {
  const out = {};
  for (const nu of NUTRIENTS) out[nu.key] = { min: nu.min, target: nu.target, warn: nu.warn, max: nu.max };
  return out;
}
export function defaultProfile() {
  return { heightFt: '', heightIn: '', age: '', sex: 'male', currentWeight: '', startWeight: '', goalWeight: '', activity: '1.55', pace: '500' };
}
export function normalizeDay(dayObj, key) {
  const d = (dayObj && typeof dayObj === 'object') ? dayObj : { schemaVersion: 3, date: key, modules: {} };
  if (!d.modules || typeof d.modules !== 'object') d.modules = {};
  if (!d.modules.nutrition || !Array.isArray(d.modules.nutrition.entries)) {
    d.modules.nutrition = { entries: [] };
  }
  return d;
}
export function freshState() {
  return {
    schemaVersion: 3,
    ingredients: [],
    foods: [],
    targets: defaultTargets(),
    profile: defaultProfile(),
    days: {},
    weightLogs: [],
    ui: { xpCompact: false, trendsRange: 7, foodSort: 'alpha-asc', logSectionOpen: true, foodsSectionOpen: true, spendValMetric: 'protein', spendValSrc: 'foods' }
  };
}
export function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') {
        return normalizeImportedData(p);
      }
    }
  } catch (_) {}
  return memoryFallback ? JSON.parse(JSON.stringify(memoryFallback)) : freshState();
}
export function saveState() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store.state));
  } catch (_) {
    memoryFallback = JSON.parse(JSON.stringify(store.state));
  }
}
export function ensureDay(key) {
  store.state.days[key] = normalizeDay(store.state.days[key], key);
  return store.state.days[key];
}

// Helpers
export function toDateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function parseDateKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function shiftDateKey(k, delta) {
  const d = parseDateKey(k);
  d.setDate(d.getDate() + delta);
  return toDateKey(d);
}
export function nowTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export function fmtTime12(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return '--:--';
  const [hS, mS] = hhmm.split(':');
  const h = parseInt(hS, 10);
  return `${h % 12 || 12}:${mS} ${h >= 12 ? 'PM' : 'AM'}`;
}
export function fmtDateLabel(k) {
  const today = toDateKey(new Date());
  const yest = shiftDateKey(today, -1);
  const short = parseDateKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (k === today) return `Today · ${short}`;
  if (k === yest) return `Yesterday · ${short}`;
  return short;
}
export function uid(p = 'id') { return `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`; }
export function fmtVal(n, dec = 0) {
  if (!Number.isFinite(n)) return '0';
  if (dec === 0) return Math.round(n).toLocaleString();
  return n.toFixed(dec).replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
}
export function fmtMoney(n) {
  const v = Number.isFinite(n) ? n : 0;
  return '$' + v.toFixed(2);
}
export function esc(str) {
  return String(str || '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
export function normalizeQty(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}
export function emptyNutrients() {
  const o = {};
  for (const nu of NUTRIENTS) o[nu.key] = 0;
  return o;
}
export function defaultUnitsPerServing(baseAmt, baseUnit, targetUnit) {
  if (targetUnit === baseUnit) return Number(baseAmt) || 1;
  if (WEIGHT_TO_G[baseUnit] && WEIGHT_TO_G[targetUnit]) return Number(((baseAmt * WEIGHT_TO_G[baseUnit]) / WEIGHT_TO_G[targetUnit]).toFixed(3));
  if (VOL_TO_ML[baseUnit] && VOL_TO_ML[targetUnit]) return Number(((baseAmt * VOL_TO_ML[baseUnit]) / VOL_TO_ML[targetUnit]).toFixed(3));
  return 1;
}
export function getIngredient(id) { return store.state.ingredients.find(i => i.id === id) || null; }

// Cost, Nutrient & Snapshot calculations
export function getIngCostPerServing(ing) {
  if (!ing) return 0;
  const spc = Number(ing.servingsPerContainer);
  const cost = Number(ing.containerCost);
  if (spc > 0 && cost >= 0) return cost / spc;
  return 0;
}
export function calcItemServings(ing, amount, unit) {
  if (!ing) return 0;
  const amt = Math.max(0, Number(amount) || 0);
  const ups = (ing.unitsPerServing && Number(ing.unitsPerServing[unit]) > 0)
    ? Number(ing.unitsPerServing[unit])
    : (Number(ing.baseAmt) || 1);
  return amt / ups;
}
export function calcItemNutrients(ing, amount, unit) {
  const out = emptyNutrients();
  if (!ing) return out;
  const servings = calcItemServings(ing, amount, unit);
  for (const nu of NUTRIENTS) out[nu.key] = (Number(ing.nutrients && ing.nutrients[nu.key]) || 0) * servings;
  return out;
}
export function calcFoodNutrients(food) {
  const sum = emptyNutrients();
  if (!food || !Array.isArray(food.items)) return sum;
  for (const it of food.items) {
    const n = calcItemNutrients(getIngredient(it.ingId), it.amount, it.unit);
    for (const nu of NUTRIENTS) sum[nu.key] += n[nu.key];
  }
  return sum;
}
export function calcFoodCost(food) {
  if (!food || !Array.isArray(food.items)) return 0;
  let total = 0;
  for (const it of food.items) {
    const ing = getIngredient(it.ingId);
    total += calcItemServings(ing, it.amount, it.unit) * getIngCostPerServing(ing);
  }
  return total;
}
export function createEntrySnapshot(food) {
  return {
    name: food.name,
    icon: food.icon || '🍽️',
    nutrients: calcFoodNutrients(food),
    cost: calcFoodCost(food)
  };
}
export function getEntryDisplay(entry) {
  if (entry.snapshot) return { name: entry.snapshot.name, icon: entry.snapshot.icon || '🍽️' };
  const f = store.state.foods.find(x => x.id === entry.foodId);
  return f ? { name: f.name, icon: f.icon || '🍽️' } : { name: 'Removed Food', icon: '🍽️' };
}
export function getEntryNutrients(entry) {
  if (entry.snapshot && entry.snapshot.nutrients) return entry.snapshot.nutrients;
  const f = store.state.foods.find(x => x.id === entry.foodId);
  return f ? calcFoodNutrients(f) : emptyNutrients();
}
export function getEntryCost(entry) {
  if (entry.snapshot && Number.isFinite(Number(entry.snapshot.cost))) return Number(entry.snapshot.cost);
  const f = store.state.foods.find(x => x.id === entry.foodId);
  return f ? calcFoodCost(f) : 0;
}
export function hasDayLogs(dateKey) {
  return ((store.state.days[dateKey]?.modules?.nutrition?.entries) || []).length > 0;
}
export function calcDayNutrients(dateKey) {
  const sum = emptyNutrients();
  const entries = store.state.days[dateKey]?.modules?.nutrition?.entries || [];
  for (const entry of entries) {
    const fn = getEntryNutrients(entry);
    const qty = normalizeQty(entry.qty) || 1;
    for (const nu of NUTRIENTS) sum[nu.key] += (Number(fn[nu.key]) || 0) * qty;
  }
  return sum;
}
export function calcDayCost(dateKey) {
  const entries = store.state.days[dateKey]?.modules?.nutrition?.entries || [];
  let sum = 0;
  for (const entry of entries) {
    sum += getEntryCost(entry) * (normalizeQty(entry.qty) || 1);
  }
  return sum;
}
export function getNutrientDenom(nu, t) {
  if (nu.isLimit) {
    return (t.max && t.max > 0) ? t.max : ((t.target && t.target > 0) ? t.target : 1);
  }
  return (t.target && t.target > 0) ? t.target : ((t.max && t.max > 0) ? t.max : 1);
}
export function isGoalMet(nu, val, t, hasLogs = true) {
  if (nu.isLimit) {
    if (!hasLogs) return false;
    const cap = (t.max !== null && t.max !== undefined) ? t.max : t.target;
    return cap !== null && cap !== undefined ? val <= cap : true;
  }
  const goal = t.target;
  if (!goal || goal <= 0) return false;
  const hitGoal = val >= goal;
  const underMax = (t.max === null || t.max === undefined) || val <= t.max;
  return hitGoal && underMax;
}
export function getCalorieScaleFactor() {
  if (store.state?.ui?.autoScaleTargets === false) return 1;
  const calTarget = Number(store.state?.targets?.calories?.target) || 2000;
  return Math.max(0.4, Math.min(3.5, calTarget / 2000));
}

export function getEffectiveTarget(key) {
  const nu = NUTRIENT_MAP[key];
  const base = (store.state?.targets && store.state.targets[key]) || (nu ? { min: nu.min, target: nu.target, warn: nu.warn, max: nu.max } : {});
  if (key === 'calories') return base;
  const scale = getCalorieScaleFactor();
  if (Math.abs(scale - 1) < 0.0001) return base;
  const dec = nu ? nu.dec : 1;
  const roundVal = v => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    const scaled = n * scale;
    return dec === 0 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
  };
  return {
    min: roundVal(base.min),
    target: roundVal(base.target),
    warn: roundVal(base.warn),
    max: roundVal(base.max)
  };
}

export function calcNavyBodyComp() {
  const logs = [...(store.state?.weightLogs || [])].sort((a, b) => a.date.localeCompare(b.date));
  const waistLogs = logs.filter(w => Number.isFinite(w.waist) && w.waist > 0);
  const neckLogs = logs.filter(w => Number.isFinite(w.neck) && w.neck > 0);
  const wtLogs = logs.filter(w => Number.isFinite(w.weight) && w.weight > 0);

  const waist = waistLogs.length ? waistLogs[waistLogs.length - 1].waist : null;
  const neck = neckLogs.length ? neckLogs[neckLogs.length - 1].neck : null;
  const weightLb = wtLogs.length ? wtLogs[wtLogs.length - 1].weight : (Number(store.state?.profile?.currentWeight) || null);
  const heightIn = (Number(store.state?.profile?.heightFt) || 0) * 12 + (Number(store.state?.profile?.heightIn) || 0);
  const whtr = (waist && heightIn > 0) ? (waist / heightIn) : null;

  if (!waist || !neck || heightIn <= 0 || waist <= neck) {
    return { ready: false, waist, neck, weightLb, heightIn, whtr, waistLogs, neckLogs };
  }

  // U.S. Navy circumference formula (inches): 86.010*log10(waist - neck) - 70.041*log10(height) + 36.76
  const rawBf = 86.010 * Math.log10(waist - neck) - 70.041 * Math.log10(heightIn) + 36.76;
  const bfPct = Math.min(60, Math.max(3, rawBf));
  const fatMassLb = weightLb ? weightLb * (bfPct / 100) : null;
  const lbmLb = weightLb ? (weightLb - fatMassLb) : null;
  const lbmKg = lbmLb ? lbmLb * 0.45359237 : null;
  const heightM = heightIn * 0.0254;
  const ffmi = (lbmKg && heightM > 0) ? (lbmKg / (heightM * heightM)) : null;
  const normFfmi = ffmi !== null ? (ffmi + 6.1 * (1.8 - heightM)) : null;

  // Katch-McArdle BMR = 370 + 21.6 * LBM(kg)
  const act = Number(store.state?.profile?.activity) || 1.55;
  const katchBmr = lbmKg ? Math.round(370 + 21.6 * lbmKg) : null;
  const katchTdee = katchBmr ? Math.round(katchBmr * act) : null;

  return {
    ready: true, waist, neck, weightLb, heightIn, whtr,
    bfPct, fatMassLb, lbmLb, lbmKg, ffmi, normFfmi, katchBmr, katchTdee,
    waistLogs, neckLogs
  };
}

export function countBioGoalsMet(totals, hasLogs = true) {
  let met = 0;
  for (const nu of SCORED_NUTRIENTS) {
    const t = getEffectiveTarget(nu.key);
    if (isGoalMet(nu, totals[nu.key] || 0, t, hasLogs)) met++;
  }
  return met;
}
export function calcStreak() {
  const todayKey = toDateKey(new Date());
  const target = Number(store.state.targets.calories?.target) || 2500;
  let streak = 0;
  let check = todayKey;
  if (calcDayNutrients(todayKey).calories < target) check = shiftDateKey(todayKey, -1);
  for (let i = 0; i < 365; i++) {
    if (calcDayNutrients(check).calories >= target) { streak++; check = shiftDateKey(check, -1); }
    else break;
  }
  return streak;
}
export function calcMonthStats(year, monthIdx) {
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  let totalCost = 0, totalCals = 0, totalProtein = 0, loggedDays = 0;
  const daily = [];
  const foodMap = {};
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const entries = (store.state.days[key]?.modules?.nutrition?.entries) || [];
    const dayCost = calcDayCost(key);
    const dayNutr = calcDayNutrients(key);
    const dayCals = dayNutr.calories;
    const dayPro = dayNutr.protein;
    const foodsToday = [];
    if (entries.length > 0) {
      loggedDays++;
      totalCost += dayCost;
      totalCals += dayCals;
      totalProtein += dayPro;
      for (const e of entries) {
        const disp = getEntryDisplay(e);
        const qty = normalizeQty(e.qty) || 1;
        const fc = getEntryCost(e);
        const keyId = e.foodId || `snap_${disp.name}`;
        foodsToday.push(disp.name);
        if (!foodMap[keyId]) foodMap[keyId] = { name: disp.name, icon: disp.icon, servings: 0, unitCost: fc, totalCost: 0 };
        foodMap[keyId].servings = normalizeQty(foodMap[keyId].servings + qty);
        foodMap[keyId].totalCost += fc * qty;
      }
    }
    daily.push({ day: d, key, cost: dayCost, cals: dayCals, hasLog: entries.length > 0, foods: [...new Set(foodsToday)] });
  }
  const avgPerDay = loggedDays > 0 ? totalCost / loggedDays : 0;
  const projected = avgPerDay * daysInMonth;
  const costPer1k = totalCals > 0 ? (totalCost / totalCals) * 1000 : 0;
  const costPer50gPro = totalProtein > 0 ? (totalCost / totalProtein) * 50 : 0;
  const drivers = Object.values(foodMap).sort((a, b) => b.totalCost - a.totalCost);
  return { daysInMonth, totalCost, totalCals, totalProtein, loggedDays, avgPerDay, projected, costPer1k, costPer50gPro, daily, drivers };
}

export function normalizeImportedData(rawObj) {
  let p = rawObj;
  if (typeof p === 'string') p = JSON.parse(p);
  if (!p || typeof p !== 'object') throw new Error('Invalid JSON object');
  const base = freshState();
  const incomingIngs = Array.isArray(p.ingredients)
    ? p.ingredients
    : (Array.isArray(p.customIngredients) ? p.customIngredients : []);
  const mergedIngredients = incomingIngs.map(ing => ({
    ...ing,
    servingsPerContainer: ing.servingsPerContainer ?? null,
    containerCost: ing.containerCost ?? null
  }));
  const normalizedDays = {};
  if (p.days && typeof p.days === 'object') {
    for (const [dk, dv] of Object.entries(p.days)) {
      normalizedDays[dk] = normalizeDay(dv, dk);
    }
  }
  return {
    schemaVersion: 3,
    ingredients: mergedIngredients,
    foods: Array.isArray(p.foods) ? p.foods : [],
    targets: { ...base.targets, ...(p.targets || {}) },
    profile: { ...base.profile, ...(p.profile || {}) },
    days: normalizedDays,
    weightLogs: Array.isArray(p.weightLogs)
      ? p.weightLogs
          .filter(w => w && typeof w.date === 'string')
          .map(w => {
            const out = { date: w.date };
            const wt = Number(w.weight);
            if (Number.isFinite(wt) && wt > 0) out.weight = Math.round(wt * 10) / 10;
            ['waist', 'neck'].forEach(k => {
              const v = Number(w[k]);
              if (Number.isFinite(v) && v > 0) out[k] = Math.round(v * 10) / 10;
            });
            return out;
          })
          .filter(w => w.weight || w.waist || w.neck)
          .sort((a, b) => a.date.localeCompare(b.date))
      : [],
    ui: { ...base.ui, ...(p.ui || {}) }
  };
}

// Runtime store.state

// Helper to safely get entries for any date key
export function getDayEntries(dateKey) {
  return (store.state.days[dateKey]?.modules?.nutrition?.entries) || [];
}
export function evaluateStatus(val, t, isLimit, hasLogs = true) {
  const hasMax = (t.max !== null && t.max !== undefined && t.max > 0);
  const hasWarn = (t.warn !== null && t.warn !== undefined && t.warn > 0);
  const hasMin = (t.min !== null && t.min !== undefined && t.min > 0);
  if (isLimit) {
    if (!hasLogs) return { label: 'Not started', cardCls: '', fillCls: 'fill-progress', trackCls: '', txtCls: '', met: false, over: false };
    if (hasMax && val > t.max) return { label: 'Over max', cardCls: 'store.state-over', fillCls: 'fill-over overfill', trackCls: 'pulse-over-red', txtCls: 'status-txt-over', met: false, over: true };
    if (hasWarn && val >= t.warn) return { label: 'Approaching limit', cardCls: 'store.state-warn', fillCls: 'fill-warn', trackCls: '', txtCls: 'status-txt-warn', met: true, over: false };
    return { label: 'Safely under limit', cardCls: 'store.state-optimal', fillCls: 'fill-optimal', trackCls: '', txtCls: 'status-txt-optimal', met: true, over: false };
  }
  if (hasMax && val > t.max) return { label: 'Over max', cardCls: 'store.state-over', fillCls: 'fill-over overfill', trackCls: 'pulse-over-red', txtCls: 'status-txt-over', met: false, over: true };
  if (hasWarn && val >= t.warn) return { label: 'Approaching limit', cardCls: 'store.state-warn', fillCls: 'fill-warn overfill', trackCls: '', txtCls: 'status-txt-warn', met: true, over: true };
  if (t.target && val > t.target) return { label: 'Optimal (surplus)', cardCls: 'store.state-optimal', fillCls: 'fill-optimal overfill', trackCls: 'pulse-over-green', txtCls: 'status-txt-optimal', met: true, over: true };
  if (t.target && val >= t.target) return { label: 'Optimal', cardCls: 'store.state-optimal', fillCls: 'fill-optimal', trackCls: '', txtCls: 'status-txt-optimal', met: true, over: false };
  if (hasMin && val >= t.min) return { label: 'Minimum reached', cardCls: '', fillCls: 'fill-progress', trackCls: '', txtCls: 'status-txt-optimal', met: false, over: false };
  if (val === 0) return { label: 'Not started', cardCls: '', fillCls: 'fill-progress', trackCls: '', txtCls: '', met: false, over: false };
  return { label: 'In progress', cardCls: '', fillCls: 'fill-progress', trackCls: '', txtCls: '', met: false, over: false };
}

export function calcMifflin() {
  const p = store.state.profile;
  const ft = Number(p.heightFt) || 0;
  const inc = Number(p.heightIn) || 0;
  const totalIn = ft * 12 + inc;
  const cm = totalIn * 2.54;
  const kg = (Number(p.currentWeight) || 0) * 0.453592;
  const age = Number(p.age) || 0;
  if (cm <= 0 || kg <= 0 || age <= 0) return { tdee: null, rec: null };
  const bmr = 10 * kg + 6.25 * cm - 5 * age + (p.sex === 'female' ? -161 : 5);
  const tdee = Math.round(bmr * (Number(p.activity) || 1.55));
  const rec = Math.max(1200, Math.round(tdee + (Number(p.pace) || 0)));
  return { tdee, rec };
}

export function computeWeightEwmaSeries(wtLogs, tauDays = 21) {
  const map = {};
  let trend = null;
  let prevMs = null;
  for (const w of wtLogs) {
    const ms = parseDateKey(w.date).getTime();
    if (trend === null) {
      trend = w.weight;
    } else {
      const dt = Math.max(0.5, (ms - prevMs) / 86400000);
      const alpha = 1 - Math.exp(-dt / tauDays);
      trend = trend + alpha * (w.weight - trend);
    }
    prevMs = ms;
    map[w.date] = trend;
  }
  return { map, latestTrend: trend };
}

export function calcAdaptiveTdee() {
  const wtLogs = [...(store.state.weightLogs || [])]
    .filter(w => Number.isFinite(w.weight) && w.weight > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const latest = wtLogs.length ? wtLogs[wtLogs.length - 1] : null;
  const { latestTrend } = computeWeightEwmaSeries(wtLogs, 21);
  if (wtLogs.length < 2) {
    return { ready: false, count: wtLogs.length, spanDays: 0, foodDays: 0, latest, ewma: latestTrend };
  }
  const endDate = latest.date;
  const cutoff = shiftDateKey(endDate, -42);
  let win = wtLogs.filter(w => w.date >= cutoff);
  if (win.length < 2) win = wtLogs.slice(-2);
  const startDate = win[0].date;
  const startMs = parseDateKey(startDate).getTime();
  const spanDays = Math.round((parseDateKey(endDate).getTime() - startMs) / 86400000);

  // OLS linear regression across all weigh-ins in the window (resistant to single water spikes)
  const pts = win.map(w => ({ x: (parseDateKey(w.date).getTime() - startMs) / 86400000, y: w.weight }));
  const n = pts.length;
  const meanX = pts.reduce((a, p) => a + p.x, 0) / n;
  const meanY = pts.reduce((a, p) => a + p.y, 0) / n;
  let num = 0, den = 0;
  for (const p of pts) {
    num += (p.x - meanX) * (p.y - meanY);
    den += (p.x - meanX) * (p.x - meanX);
  }
  const slopePerDay = den > 0 ? (num / den) : 0;
  const weeklyRate = slopePerDay * 7;

  // Partial-day filter: exclude obvious incomplete days (<50% of cal target) when >=4 full days exist
  const calTarget = (store.state.targets.calories && store.state.targets.calories.target) ? Number(store.state.targets.calories.target) : 2000;
  const minFullCal = Math.max(500, calTarget * 0.5);
  const allCals = [];
  const fullCals = [];
  for (let i = 0; i <= spanDays; i++) {
    const dk = shiftDateKey(startDate, i);
    if (hasDayLogs(dk)) {
      const c = calcDayNutrients(dk).calories;
      if (c > 0) {
        allCals.push(c);
        if (c >= minFullCal) fullCals.push(c);
      }
    }
  }
  const usedCals = fullCals.length >= 4 ? fullCals : allCals;
  const foodDays = usedCals.length;
  const filteredOut = fullCals.length >= 4 ? (allCals.length - fullCals.length) : 0;

  const ready = spanDays >= 7 && foodDays >= 4;
  if (!ready) {
    return { ready: false, count: wtLogs.length, spanDays, foodDays, latest, ewma: latestTrend };
  }
  const avgCals = usedCals.reduce((a, c) => a + c, 0) / foodDays;
  const rawTdee = avgCals - slopePerDay * 3500;
  const tdee = Math.round(Math.min(6500, Math.max(1000, rawTdee)));
  const pace = Number(store.state.profile.pace) || 0;
  const rec = Math.max(1200, Math.round(tdee + pace));

  // Goal weight ETA if moving toward goal
  let etaText = null;
  const gw = Number(store.state.profile.goalWeight) || 0;
  if (gw > 0 && latestTrend && Math.abs(gw - latestTrend) >= 0.3 && Math.abs(weeklyRate) >= 0.08) {
    const diff = gw - latestTrend;
    if ((diff > 0 && weeklyRate > 0) || (diff < 0 && weeklyRate < 0)) {
      const weeks = Math.abs(diff / weeklyRate);
      if (weeks <= 156) {
        const etaDate = shiftDateKey(endDate, Math.round(weeks * 7));
        etaText = parseDateKey(etaDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
  }

  return {
    ready: true, count: wtLogs.length, spanDays, foodDays, filteredOut,
    avgCals: Math.round(avgCals), slopePerDay, weeklyRate,
    tdee, rec, latest, ewma: latestTrend, etaText
  };
}

let confirmCb = null;

// Toast & Confirm
export const confirmBackdrop = document.getElementById('confirmModalBackdrop');
export function toast(msg) {
  const w = document.getElementById('toastWrap');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  w.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .22s ease, transform .22s ease';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 230);
  }, 1850);
}
export function openConfirm(title, msg, cb) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMsg').textContent = msg;
  confirmCb = cb;
  confirmBackdrop.classList.add('open');
}
export function closeConfirm() { confirmBackdrop.classList.remove('open'); confirmCb = null; }
document.getElementById('confirmCancelBtn').addEventListener('click', closeConfirm);
document.getElementById('confirmOkBtn').addEventListener('click', () => { const fn = confirmCb; closeConfirm(); if (fn) fn(); });
confirmBackdrop.addEventListener('click', ev => { if (ev.target === confirmBackdrop) closeConfirm(); });

export function captureDayStatus(dk) {
  const totals = calcDayNutrients(dk);
  const hasLogs = hasDayLogs(dk);
  const out = {};
  for (const nu of NUTRIENTS) {
    const val = totals[nu.key] || 0;
    const t = getEffectiveTarget(nu.key);
    const st = evaluateStatus(val, t, !!nu.isLimit, hasLogs);
    const isOverMax = (t.max !== null && t.max !== undefined && t.max > 0 && val > t.max);
    out[nu.key] = { met: !!st.met, isOverMax };
  }
  return out;
}

export function updateDailyTabFlair(animateKind = '') {
  const btn = document.getElementById('dailyTabBtn');
  const badge = document.getElementById('dailyFlairBadge');
  if (!btn || !badge) return;
  const sameDay = store.pendingDailyFlair.date === store.currentDate;
  const hitCount = sameDay ? store.pendingDailyFlair.hit.size : 0;
  const overCount = sameDay ? store.pendingDailyFlair.over.size : 0;
  btn.classList.remove('flair-hit', 'flair-over', 'flair-mixed', 'flair-pop', 'flair-shake');
  if (hitCount === 0 && overCount === 0) {
    badge.textContent = '';
    return;
  }
  if (hitCount > 0 && overCount > 0) {
    btn.classList.add('flair-mixed');
    badge.textContent = `✨${hitCount} !${overCount}`;
  } else if (overCount > 0) {
    btn.classList.add('flair-over');
    badge.textContent = `!${overCount}`;
  } else {
    btn.classList.add('flair-hit');
    badge.textContent = `✨${hitCount}`;
  }
  if (animateKind) {
    void btn.offsetWidth;
    btn.classList.add(animateKind === 'over' ? 'flair-shake' : 'flair-pop');
  }
}

export function diffDailyFlair(before, dk) {
  const after = captureDayStatus(dk);
  const newHits = [];
  const newOvers = [];
  for (const nu of NUTRIENTS) {
    const b = before[nu.key] || { met: false, isOverMax: false };
    const a = after[nu.key] || { met: false, isOverMax: false };
    if (!nu.isLimit && !b.met && a.met) newHits.push(nu.key);
    if (!b.isOverMax && a.isOverMax) newOvers.push(nu.key);
  }
  if (!newHits.length && !newOvers.length) return;
  if (store.activeTab === 'xp') {
    store.activeDailyReveal = { hit: new Set(newHits), over: new Set(newOvers) };
    if (store.revealClearTimer) clearTimeout(store.revealClearTimer);
    store.revealClearTimer = setTimeout(() => { store.activeDailyReveal = { hit: new Set(), over: new Set() }; }, 4000);
    return;
  }
  if (store.pendingDailyFlair.date !== dk) {
    store.pendingDailyFlair = { date: dk, hit: new Set(), over: new Set() };
  }
  newHits.forEach(k => store.pendingDailyFlair.hit.add(k));
  newOvers.forEach(k => store.pendingDailyFlair.over.add(k));
  updateDailyTabFlair(newOvers.length ? 'over' : 'hit');
}

export function clearDailyFlair() {
  store.pendingDailyFlair = { date: null, hit: new Set(), over: new Set() };
  store.activeDailyReveal = { hit: new Set(), over: new Set() };
  if (store.revealClearTimer) { clearTimeout(store.revealClearTimer); store.revealClearTimer = null; }
  updateDailyTabFlair();
}

export function syncSvgDimensions(svg, shell, fallbackW, fallbackH) {
  const W = Math.max(240, Math.round(shell.clientWidth) || fallbackW);
  const H = Math.max(180, Math.round(shell.clientHeight) || fallbackH);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H));
  return { W, H };
}

// Initialize persisted state and currentDate
store.state = loadState();
store.currentDate = toDateKey(new Date());
