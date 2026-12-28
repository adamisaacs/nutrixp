import {
  APP_VERSION, STORAGE_KEY, DEFAULT_WORKER_URL, DEFAULT_CLOUD_USER, APP_THEMES,
  ALL_UNITS, WEIGHT_TO_G, VOL_TO_ML,
  NUTRIENTS, NUTRIENT_MAP, SCORED_NUTRIENTS, CALORIE_SCALED_NUTRIENTS
} from './constants.js';

const nowD = new Date();

export const store = {
  state: null,
  currentDate: null,
  activeTab: 'profile',
  pantrySubTab: 'stock',
  trendsSubTab: 'food',
  wtChartRange: 90,
  recapMode: 'week',
  spendYear: nowD.getFullYear(),
  spendMonth: nowD.getMonth(),
  builderState: { editFoodId: null, name: '', icon: '🍽️', mealTypes: [], items: [] },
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
export const GARMIN_PIN_KEY = 'nutrixp_garmin_pin';
export function defaultProfile() {
  return { heightFt: '', heightIn: '', age: '', sex: 'male', currentWeight: '', startWeight: '', goalWeight: '', pace: '0' };
}
export function defaultSettings() {
  return {
    garminWorkerUrl: DEFAULT_WORKER_URL,
    garminSyncDays: 14,
    garminLastSync: null,
    cloudUser: DEFAULT_CLOUD_USER,
    cloudLastBackup: null,
    dayCutoffHour: 4,
    lateMealCutoffMins: 1380,
    theme: 'midnight-emerald'
  };
}
export function getGarminPin() {
  try { return window.localStorage.getItem(GARMIN_PIN_KEY) || ''; } catch (_) { return ''; }
}
export function setGarminPin(pin) {
  try {
    const clean = String(pin || '').trim();
    if (clean) window.localStorage.setItem(GARMIN_PIN_KEY, clean);
    else window.localStorage.removeItem(GARMIN_PIN_KEY);
  } catch (_) {}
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
    targetsVersion: 2,
    ingredients: [],
    foods: [],
    targets: defaultTargets(),
    profile: defaultProfile(),
    days: {},
    weightLogs: [],
    shoppingList: [],
    settings: defaultSettings(),
    ui: { xpCompact: false, trendsRange: 7, foodSort: 'alpha-asc', logSectionOpen: true, foodsSectionOpen: true, pantrySubTab: 'stock', spendValMetric: 'protein', spendValSrc: 'foods' }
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
export function getDayCutoffHour() {
  const h = Number(store.state?.settings?.dayCutoffHour);
  return Number.isFinite(h) ? Math.max(0, Math.min(6, Math.floor(h))) : 4;
}
export function applyTheme(themeId = null) {
  const id = themeId || store.state?.settings?.theme || 'midnight-emerald';
  const theme = APP_THEMES.find(t => t.id === id) || APP_THEMES[0];
  const mode = theme.mode === 'light' ? 'light' : 'dark';
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.theme = theme.id;
    document.documentElement.dataset.themeMode = mode;
    if (document.documentElement.style) {
      document.documentElement.style.colorScheme = `${mode} only`;
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme.themeColor);
    const csMeta = document.querySelector('meta[name="color-scheme"]');
    if (csMeta) csMeta.setAttribute('content', `${mode} only`);
  }
  return theme;
}

export function getLateMealCutoffMins() {
  const m = Number(store.state?.settings?.lateMealCutoffMins);
  return Number.isFinite(m) ? Math.max(1200, Math.min(1500, Math.round(m))) : 1380;
}
export function fmtLateCutoffLabel(mins = null) {
  const total = mins !== null ? mins : getLateMealCutoffMins();
  const norm = ((Math.round(total) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
}
export function getLogicalTodayKey(now = new Date()) {
  const cutoff = getDayCutoffHour();
  const d = new Date(now.getTime() - cutoff * 3600000);
  return toDateKey(d);
}
export function getTimeOfDayMealTypes(now = new Date()) {
  const cutoff = getDayCutoffHour();
  const h = now.getHours();
  if (h >= cutoff && h < 11) return { types: ['breakfast', 'snack'], label: 'Morning · Breakfast & Snack' };
  if (h >= 11 && h < 16) return { types: ['lunch', 'snack'], label: 'Midday · Lunch & Snack' };
  if (h >= 16 && h < 22) return { types: ['dinner', 'snack'], label: 'Evening · Dinner & Snack' };
  return { types: ['snack'], label: 'Late Night · Snack' };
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
export function parseLogicalMins(hhmm) {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return null;
  const [hS, mS] = hhmm.split(':');
  const h = parseInt(hS, 10), m = parseInt(mS, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  const raw = h * 60 + m;
  const cutoffMins = getDayCutoffHour() * 60;
  return raw < cutoffMins ? raw + 1440 : raw;
}
export function isLateNightTimestamp(hhmm) {
  const m = parseLogicalMins(hhmm);
  return m !== null && m >= 1440;
}
export function fmtTime12(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return '--:--';
  const [hS, mS] = hhmm.split(':');
  const h = parseInt(hS, 10);
  return `${h % 12 || 12}:${mS} ${h >= 12 ? 'PM' : 'AM'}`;
}
export function fmtDateLabel(k) {
  const today = getLogicalTodayKey();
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
const SVG_CACHE_KEY = 'nutrixp_svg_cache';
const svgMemCache = (() => {
  try {
    const raw = window.localStorage.getItem(SVG_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_) { return {}; }
})();
let svgPersistTimer = null;
function persistSvgCache() {
  if (svgPersistTimer) clearTimeout(svgPersistTimer);
  svgPersistTimer = setTimeout(() => {
    try {
      const keys = Object.keys(svgMemCache);
      if (keys.length > 400) {
        for (const k of keys.slice(0, keys.length - 400)) delete svgMemCache[k];
      }
      window.localStorage.setItem(SVG_CACHE_KEY, JSON.stringify(svgMemCache));
    } catch (_) {}
  }, 400);
}

export function getCachedSvg(id) {
  return svgMemCache[id] || null;
}
export function setCachedSvg(id, entry, persist = false) {
  if (!id || !entry || !entry.body) return;
  svgMemCache[id] = { body: entry.body, w: entry.w || 24, h: entry.h || 24 };
  if (persist) persistSvgCache();
}

const ICONIFY_HOSTS = ['https://api.iconify.design', 'https://api.simplesvg.com', 'https://api.unisvg.com'];

export async function batchFetchSvgs(ids, persist = false) {
  const byPrefix = {};
  for (const rawId of ids) {
    const clean = String(rawId || '').replace(/^svg:/, '');
    if (!clean.includes(':') || svgMemCache[clean]) continue;
    const [prefix, name] = clean.split(':');
    if (!prefix || !name) continue;
    (byPrefix[prefix] ||= []).push(name);
  }
  const tasks = [];
  for (const [prefix, names] of Object.entries(byPrefix)) {
    const unique = [...new Set(names)];
    for (let i = 0; i < unique.length; i += 45) {
      const chunk = unique.slice(i, i + 45);
      tasks.push((async () => {
        let data = null;
        for (const host of ICONIFY_HOSTS) {
          try {
            const url = `${host}/${encodeURIComponent(prefix)}.json?icons=${encodeURIComponent(chunk.join(','))}`;
            const res = await fetch(url);
            if (!res.ok) continue;
            data = await res.json();
            if (data && (data.icons || data.aliases)) break;
          } catch (_) {}
        }
        if (!data) return;
        const defW = data.width || 24;
        const defH = data.height || 24;
        const icons = data.icons || {};
        for (const [n, iconObj] of Object.entries(icons)) {
          if (!iconObj || !iconObj.body) continue;
          svgMemCache[`${prefix}:${n}`] = {
            body: iconObj.body,
            w: iconObj.width || defW,
            h: iconObj.height || defH
          };
        }
        const aliases = data.aliases || {};
        for (const [aliasName, aliasObj] of Object.entries(aliases)) {
          if (!aliasObj || !aliasObj.parent) continue;
          let target = aliasObj.parent;
          let guard = 0;
          while (aliases[target] && aliases[target].parent && guard++ < 5) target = aliases[target].parent;
          const base = icons[target];
          if (!base || !base.body) continue;
          svgMemCache[`${prefix}:${aliasName}`] = {
            body: base.body,
            w: aliasObj.width || base.width || defW,
            h: aliasObj.height || base.height || defH
          };
        }
        if (persist) persistSvgCache();
      })());
    }
  }
  if (tasks.length) await Promise.all(tasks);
}

let hydrateTimer = null;
const pendingHydrate = new Set();
function scheduleSvgHydrate(id) {
  pendingHydrate.add(id);
  if (hydrateTimer) return;
  hydrateTimer = setTimeout(async () => {
    hydrateTimer = null;
    const batch = [...pendingHydrate];
    pendingHydrate.clear();
    await batchFetchSvgs(batch, true);
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-svg-slot]').forEach(el => {
      const sid = el.dataset.svgSlot;
      const entry = svgMemCache[sid];
      if (!entry) return;
      const sz = Number(el.dataset.svgSize) || 20;
      el.outerHTML = `<svg class="food-svg-icon" viewBox="0 0 ${entry.w} ${entry.h}" width="${sz}" height="${sz}" aria-hidden="true">${entry.body}</svg>`;
    });
  }, 60);
}

export function renderIcon(icon, size = 20) {
  const raw = String(icon || '🍽️').trim();
  if (raw.startsWith('svg:')) {
    const id = raw.slice(4);
    const s = Math.max(12, Math.min(48, Number(size) || 20));
    const cached = svgMemCache[id];
    if (cached && cached.body) {
      return `<svg class="food-svg-icon" viewBox="0 0 ${cached.w} ${cached.h}" width="${s}" height="${s}" aria-hidden="true">${cached.body}</svg>`;
    }
    scheduleSvgHydrate(id);
    return `<span class="food-svg-slot" data-svg-slot="${esc(id)}" data-svg-size="${s}" style="display:inline-grid;place-items:center;width:${s}px;height:${s}px;font-size:${Math.round(s * 0.8)}px;">🍽️</span>`;
  }
  return esc(raw || '🍽️');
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
  if (!food) return sum;
  if (Array.isArray(food.items) && food.items.length > 0) {
    for (const it of food.items) {
      const n = calcItemNutrients(getIngredient(it.ingId), it.amount, it.unit);
      for (const nu of NUTRIENTS) sum[nu.key] += n[nu.key];
    }
    return sum;
  }
  if (food.directNutrients && typeof food.directNutrients === 'object') {
    for (const nu of NUTRIENTS) {
      sum[nu.key] = Math.max(0, Number(food.directNutrients[nu.key]) || 0);
    }
  }
  return sum;
}
export function calcFoodCost(food) {
  if (!food) return 0;
  if (Array.isArray(food.items) && food.items.length > 0) {
    let total = 0;
    for (const it of food.items) {
      const ing = getIngredient(it.ingId);
      total += calcItemServings(ing, it.amount, it.unit) * getIngCostPerServing(ing);
    }
    return total;
  }
  return Math.max(0, Number(food.directCost) || 0);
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
export function getLimitOptCap(t) {
  const cap = (t.max !== null && t.max !== undefined) ? t.max : t.target;
  if (t.target !== null && t.target !== undefined && (cap === null || cap === undefined || t.target < cap)) return t.target;
  if (t.warn !== null && t.warn !== undefined && (cap === null || cap === undefined || t.warn < cap)) return t.warn;
  return cap;
}
export function isMinMet(nu, val, t, hasLogs = true) {
  if (nu.isLimit) {
    if (!hasLogs) return false;
    const cap = (t.max !== null && t.max !== undefined) ? t.max : t.target;
    return cap !== null && cap !== undefined ? val <= cap : true;
  }
  const floor = (t.min !== null && t.min !== undefined && t.min > 0) ? t.min : t.target;
  if (!floor || floor <= 0) return false;
  const hitFloor = val >= floor;
  const underMax = (t.max === null || t.max === undefined) || val <= t.max;
  return hitFloor && underMax;
}
export function isGoalMet(nu, val, t, hasLogs = true) {
  if (nu.isLimit) {
    if (!hasLogs) return false;
    const cap = (t.max !== null && t.max !== undefined) ? t.max : t.target;
    if (cap !== null && cap !== undefined && val > cap) return false;
    const optCap = getLimitOptCap(t);
    return optCap !== null && optCap !== undefined ? val <= optCap : true;
  }
  const goal = t.target;
  if (!goal || goal <= 0) return false;
  const hitGoal = val >= goal;
  const underMax = (t.max === null || t.max === undefined) || val <= t.max;
  return hitGoal && underMax;
}
export function calcAutoPace() {
  const { currentWeight: cw } = getTrackedWeights();
  const gw = Number(store.state?.profile?.goalWeight) || 0;
  if (!(cw > 0) || !(gw > 0)) {
    return { pace: 0, mode: 'maintain', delta: 0, absDelta: 0, label: 'Maintain' };
  }
  const delta = gw - cw;
  const absDelta = Math.abs(delta);
  if (absDelta <= 1.5) {
    return { pace: 0, mode: 'maintain', delta, absDelta, label: 'At Goal (Maintain)' };
  }
  const sign = Math.sign(delta);
  // Smooth physiologically safe curve: small gaps taper gently (~150-225 kcal/d), larger gaps scale up & cap
  const raw = Math.round((125 + absDelta * 18) / 25) * 25;
  const bwCap = Math.min(500, Math.max(250, Math.round((cw * 3.2) / 25) * 25));
  const pace = sign * Math.min(bwCap, Math.max(150, raw));
  const label = absDelta <= 6
    ? (sign > 0 ? 'Tapering gain' : 'Tapering cut')
    : (sign > 0 ? 'Auto gain' : 'Auto cut');
  return { pace, mode: sign > 0 ? 'gain' : 'lose', delta, absDelta, label };
}

export function calcAutoCaloriePlan(dateKey = null) {
  const dkNow = dateKey || store.currentDate || getLogicalTodayKey();
  const p = store.state?.profile || {};
  const ft = Number(p.heightFt) || 0;
  const inc = Number(p.heightIn) || 0;
  const cm = (ft * 12 + inc) * 2.54;
  const { currentWeight } = getTrackedWeights();
  const kg = currentWeight * 0.453592;
  const age = Number(p.age) || 0;
  const paceInfo = calcAutoPace();
  const pace = paceInfo.pace;

  // 14-day rolling average Garmin active burn (completed prior days) — always checked, even before stats!
  const activeVals = [];
  for (let i = 1; i <= 14; i++) {
    const g = getDayGarmin(shiftDateKey(dkNow, -i));
    if (g && Number.isFinite(Number(g.activeCals)) && Number(g.activeCals) > 0) {
      activeVals.push(Number(g.activeCals));
    }
  }
  const hasGarmin = activeVals.length >= 3;
  const avgActive = hasGarmin ? Math.round(activeVals.reduce((a, b) => a + b, 0) / activeVals.length) : null;

  if (cm <= 0 || kg <= 0 || age <= 0) {
    if (hasGarmin) {
      // Additive Garmin active burn on top of 1,700 kcal estimated resting baseline (zero double-dipping)
      const estBase = 1700;
      const estTdee = Math.max(1700, Math.round(estBase + avgActive));
      const rec = Math.max(1200, Math.round(estTdee + pace));
      return {
        ready: true,
        bmr: null,
        estBase,
        tdee: estTdee,
        estTdee,
        rec,
        pace,
        paceInfo,
        tier: 'garmin-est',
        sourceLabel: 'Est. Base + Garmin 14d',
        avgActive,
        garminDays: activeVals.length,
        scaleWeight: 0,
        adaptiveTdee: null,
        spanDays: 0
      };
    }
    return {
      ready: false,
      bmr: null,
      tdee: null,
      rec: null,
      pace,
      paceInfo,
      tier: 'manual',
      sourceLabel: 'Stats Needed',
      avgActive: null,
      garminDays: activeVals.length,
      scaleWeight: 0,
      adaptiveTdee: null,
      spanDays: 0
    };
  }

  const bmr = Math.round(10 * kg + 6.25 * cm - 5 * age + (p.sex === 'female' ? -161 : 5));

  // Tier 1 (Bootstrap): BMR * 1.2 | Tier 2 (Garmin): BMR + 14d avg activeCals
  const estTdee = hasGarmin ? Math.round(bmr + avgActive) : Math.round(bmr * 1.2);

  // Tier 3 (Scale-Calibrated): blend in real weight-trend TDEE (50% at 7d -> 100% at 21+ days)
  const ad = calcAdaptiveTdee();
  let tdee = estTdee;
  let tier = hasGarmin ? 'garmin' : 'bootstrap';
  let sourceLabel = hasGarmin ? 'Garmin 14d Avg' : 'BMR × 1.2 Bootstrap';
  let scaleWeight = 0;

  if (ad.ready && Number.isFinite(ad.tdee) && ad.tdee >= 1000) {
    scaleWeight = Math.min(1, Math.max(0.5, ad.spanDays / 21));
    tdee = Math.round(estTdee * (1 - scaleWeight) + ad.tdee * scaleWeight);
    tier = 'calibrated';
    sourceLabel = scaleWeight >= 0.99 ? 'Scale-Calibrated' : `Calibrating (${Math.round(scaleWeight * 100)}%)`;
  }

  const rec = Math.max(1200, Math.round(tdee + pace));
  return {
    ready: true,
    bmr,
    tdee,
    estTdee,
    rec,
    pace,
    paceInfo,
    tier,
    sourceLabel,
    avgActive,
    garminDays: activeVals.length,
    scaleWeight,
    adaptiveTdee: ad.ready ? ad.tdee : null,
    spanDays: ad.spanDays || 0
  };
}

export function calcRollingCalorieBudget(dateKey = null) {
  const dkNow = dateKey || store.currentDate || getLogicalTodayKey();
  const calBaseObj = (store.state?.targets && store.state.targets.calories) || { min: 1700, target: 2000, warn: null, max: null };
  const staticTarget = Math.max(1200, Number(calBaseObj.target) || 2000);
  const staticMin = (calBaseObj.min !== null && calBaseObj.min !== undefined && calBaseObj.min !== '') ? Number(calBaseObj.min) : null;
  const enabled = store.state?.ui?.dynamicCalories !== false;

  if (!enabled) {
    return {
      enabled: false,
      baseTarget: staticTarget,
      effectiveTarget: staticTarget,
      effectiveMin: staticMin,
      appliedDelta: 0,
      rawBank: 0,
      loggedDays: 0,
      watchDaysUsed: 0,
      tier: 'manual',
      sourceLabel: 'Fixed'
    };
  }

  const plan = calcAutoCaloriePlan(dkNow);
  const baseTarget = (plan.ready && plan.rec) ? plan.rec : staticTarget;
  const hasWatchBaseline = plan.garminDays >= 3 && plan.avgActive !== null;
  const avgActive = hasWatchBaseline ? plan.avgActive : 0;

  // Sum budget variance across the previous 6 logged days (unlogged days skipped)
  let rawBank = 0;
  let loggedDays = 0;
  let watchDaysUsed = 0;
  for (let i = 1; i <= 6; i++) {
    const dk = shiftDateKey(dkNow, -i);
    if (!hasDayLogs(dk)) continue;
    const eaten = calcDayNutrients(dk).calories || 0;
    let watchOffset = 0;
    if (hasWatchBaseline) {
      const g = getDayGarmin(dk);
      if (g && Number.isFinite(Number(g.activeCals)) && Number(g.activeCals) > 0) {
        watchOffset = Number(g.activeCals) - avgActive;
        watchDaysUsed++;
      }
    }
    rawBank += (baseTarget + watchOffset) - eaten;
    loggedDays++;
  }

  // Same-day positive Garmin exertion bonus if already synced above 14-day average
  if (hasWatchBaseline) {
    const gToday = getDayGarmin(dkNow);
    if (gToday && Number.isFinite(Number(gToday.activeCals)) && Number(gToday.activeCals) > avgActive) {
      rawBank += Number(gToday.activeCals) - avgActive;
      watchDaysUsed++;
    }
  }

  // Smooth over 3 days and cap daily swing to ±300 kcal
  const smoothed = Math.round(rawBank / 3);
  const appliedDelta = Math.max(-300, Math.min(300, smoothed));
  const effectiveTarget = Math.max(1200, Math.round(baseTarget + appliedDelta));
  const effectiveMin = plan.ready
    ? Math.max(1000, Math.round(effectiveTarget * 0.85))
    : (staticMin !== null ? Math.max(1000, Math.min(effectiveTarget, Math.round(staticMin + appliedDelta))) : null);

  return {
    enabled: true,
    baseTarget,
    effectiveTarget,
    effectiveMin,
    appliedDelta,
    rawBank: Math.round(rawBank),
    loggedDays,
    watchDaysUsed,
    tier: plan.tier,
    sourceLabel: plan.sourceLabel,
    bmr: plan.bmr,
    tdee: plan.tdee,
    avgActive: plan.avgActive
  };
}

export function getCalorieScaleFactor(dateKey = null) {
  if (store.state?.ui?.autoScaleTargets === false) return 1;
  const dyn = calcRollingCalorieBudget(dateKey);
  return Math.max(0.4, Math.min(3.5, dyn.effectiveTarget / 2000));
}

export function isCalorieScaledNutrient(key) {
  return CALORIE_SCALED_NUTRIENTS.has(key);
}

export function getEffectiveTarget(key, dateKey = null) {
  const nu = NUTRIENT_MAP[key];
  const base = (store.state?.targets && store.state.targets[key]) || (nu ? { min: nu.min, target: nu.target, warn: nu.warn, max: nu.max } : {});
  if (key === 'calories') {
    const dyn = calcRollingCalorieBudget(dateKey);
    if (!dyn.enabled) return base;
    return {
      ...base,
      min: dyn.effectiveMin,
      target: dyn.effectiveTarget
    };
  }
  if (!CALORIE_SCALED_NUTRIENTS.has(key)) return base;
  const scale = getCalorieScaleFactor(dateKey);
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

  // Katch-McArdle BMR = 370 + 21.6 * LBM(kg) + Garmin 14d avg active (or 1.2x bootstrap)
  const katchBmr = lbmKg ? Math.round(370 + 21.6 * lbmKg) : null;
  const cal = calcGarminCalibration();
  const katchTdee = katchBmr
    ? Math.round(cal.avgActiveBurn !== null ? (katchBmr + cal.avgActiveBurn) : (katchBmr * 1.2))
    : null;

  return {
    ready: true, waist, neck, weightLb, heightIn, whtr,
    bfPct, fatMassLb, lbmLb, lbmKg, ffmi, normFfmi, katchBmr, katchTdee,
    waistLogs, neckLogs
  };
}

export function countBioGoals(totals, hasLogs = true, dateKey = null) {
  let minMet = 0;
  let goalMet = 0;
  let overCount = 0;
  for (const nu of SCORED_NUTRIENTS) {
    const t = getEffectiveTarget(nu.key, dateKey);
    const val = totals[nu.key] || 0;
    if (isMinMet(nu, val, t, hasLogs)) minMet++;
    if (isGoalMet(nu, val, t, hasLogs)) goalMet++;
    if (t.max !== null && t.max !== undefined && t.max > 0 && val > t.max && (!nu.isLimit || hasLogs)) {
      overCount++;
    }
  }
  return { minMet, goalMet, overCount, total: SCORED_NUTRIENTS.length };
}
export function countBioGoalsMet(totals, hasLogs = true, dateKey = null) {
  return countBioGoals(totals, hasLogs, dateKey).minMet;
}
export function calcStreak() {
  const todayKey = getLogicalTodayKey();
  const targetFor = dk => {
    const t = getEffectiveTarget('calories', dk);
    return Number(t?.min) || Number(t?.target) || 1700;
  };
  let streak = 0;
  let check = todayKey;
  if (calcDayNutrients(todayKey).calories < targetFor(todayKey)) check = shiftDateKey(todayKey, -1);
  for (let i = 0; i < 365; i++) {
    if (calcDayNutrients(check).calories >= targetFor(check)) { streak++; check = shiftDateKey(check, -1); }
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
    containerCost: ing.containerCost ?? null,
    pantryServings: Number.isFinite(Number(ing.pantryServings))
      ? Math.max(0, Math.round(Number(ing.pantryServings) * 100) / 100)
      : 0,
    pantryLowThreshold: Number.isFinite(Number(ing.pantryLowThreshold))
      ? Math.max(0, Math.round(Number(ing.pantryLowThreshold) * 100) / 100)
      : 2
  }));
  const normalizedDays = {};
  if (p.days && typeof p.days === 'object') {
    for (const [dk, dv] of Object.entries(p.days)) {
      normalizedDays[dk] = normalizeDay(dv, dk);
    }
  }
  return {
    schemaVersion: 3,
    targetsVersion: 2,
    ingredients: mergedIngredients,
    foods: Array.isArray(p.foods) ? p.foods.map(f => ({
      ...f,
      mealTypes: Array.isArray(f.mealTypes)
        ? f.mealTypes.filter(t => ['breakfast', 'lunch', 'dinner', 'snack'].includes(t))
        : []
    })) : [],
    targets: (() => {
      const t = { ...base.targets, ...(p.targets || {}) };
      delete t.monoFat; delete t.polyFat;
      if ((Number(p.targetsVersion) || 1) < 2) {
        const LEGACY_V1 = {
          calories:    { min: 1700, target: 2000 },
          protein:     { min: 50,   target: 120 },
          totalFat:    { min: 45,   target: 78 },
          satFat:      { min: null, target: 20 },
          transFat:    { min: null, target: 0 },
          cholesterol: { min: null, target: 300 },
          totalCarbs:  { min: 130,  target: 275 },
          fiber:       { min: 28,   target: 32 },
          totalSugars: { min: null, target: 50 },
          addedSugars: { min: null, target: 50 },
          sodium:      { min: null, target: 2300 },
          vitD:        { min: 15,   target: 20 },
          calcium:     { min: 1000, target: 1300 },
          iron:        { min: 8,    target: 18 },
          potassium:   { min: 3400, target: 4700 }
        };
        for (const nu of NUTRIENTS) {
          const cur = t[nu.key];
          const leg = LEGACY_V1[nu.key];
          if (!cur || !leg) continue;
          const sameMin = (cur.min ?? null) === (leg.min ?? null);
          const sameTgt = Number(cur.target) === Number(leg.target);
          if ((sameMin && sameTgt) || (nu.key === 'sodium' && (cur.min === null || cur.min === undefined) && Number(cur.target) === 2300)) {
            t[nu.key] = { ...base.targets[nu.key] };
          }
        }
      }
      return t;
    })(),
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
    shoppingList: Array.isArray(p.shoppingList)
      ? p.shoppingList
          .filter(x => x && typeof x === 'object' && (x.type === 'ing' || x.type === 'custom'))
          .map(x => ({
            id: x.id || uid('shop'),
            type: x.type,
            ingId: x.ingId || null,
            name: x.name || '',
            containers: Math.max(0.25, Math.round((Number(x.containers) || 1) * 100) / 100),
            estPrice: (x.estPrice !== null && x.estPrice !== undefined && Number.isFinite(Number(x.estPrice)))
              ? Math.max(0, Math.round(Number(x.estPrice) * 100) / 100)
              : null,
            autoAdded: !!x.autoAdded,
            addedAt: x.addedAt || new Date().toISOString()
          }))
      : [],
    settings: (() => {
      const s = { ...base.settings, ...(p.settings || {}) };
      s.garminWorkerUrl = String(s.garminWorkerUrl || '').trim().replace(/\/+$/, '') || DEFAULT_WORKER_URL;
      s.cloudUser = String(s.cloudUser || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || DEFAULT_CLOUD_USER;
      const h = Number(s.dayCutoffHour);
      s.dayCutoffHour = Number.isFinite(h) ? Math.max(0, Math.min(6, Math.floor(h))) : 4;
      const lm = Number(s.lateMealCutoffMins);
      s.lateMealCutoffMins = Number.isFinite(lm) ? Math.max(1200, Math.min(1500, Math.round(lm))) : 1380;
      if (!s.theme || !APP_THEMES.some(t => t.id === s.theme)) s.theme = 'midnight-emerald';
      return s;
    })(),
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
    if (!hasLogs) return { label: 'Not started', cardCls: '', fillCls: 'fill-progress', trackCls: '', txtCls: '', met: false, minMet: false, goalMet: false, over: false };
    if (hasMax && val > t.max) return { label: 'Over max', cardCls: 'state-over', fillCls: 'fill-over overfill', trackCls: 'pulse-over-red', txtCls: 'status-txt-over', met: false, minMet: false, goalMet: false, over: true };
    const optCap = getLimitOptCap(t);
    if (optCap !== null && optCap !== undefined && val <= optCap) {
      return { label: 'Goal met (optimal)', cardCls: 'state-gold', fillCls: 'fill-gold', trackCls: '', txtCls: 'status-txt-gold', met: true, minMet: true, goalMet: true, over: false };
    }
    if (hasWarn && val >= t.warn) {
      return { label: 'Min met (near limit)', cardCls: 'state-warn', fillCls: 'fill-warn', trackCls: '', txtCls: 'status-txt-warn', met: true, minMet: true, goalMet: false, over: false };
    }
    return { label: 'Minimum met', cardCls: 'state-optimal', fillCls: 'fill-optimal', trackCls: '', txtCls: 'status-txt-optimal', met: true, minMet: true, goalMet: false, over: false };
  }
  if (hasMax && val > t.max) return { label: 'Over max', cardCls: 'state-over', fillCls: 'fill-over overfill', trackCls: 'pulse-over-red', txtCls: 'status-txt-over', met: false, minMet: false, goalMet: false, over: true };
  if (hasWarn && val >= t.warn) {
    const hitGoal = !!(t.target && val >= t.target);
    return { label: hitGoal ? 'Goal met (near max)' : 'Approaching limit', cardCls: 'state-warn', fillCls: 'fill-warn overfill', trackCls: '', txtCls: 'status-txt-warn', met: true, minMet: true, goalMet: hitGoal, over: true };
  }
  if (t.target && val > t.target) return { label: 'Goal met (surplus)', cardCls: 'state-gold', fillCls: 'fill-gold overfill', trackCls: 'pulse-over-gold', txtCls: 'status-txt-gold', met: true, minMet: true, goalMet: true, over: true };
  if (t.target && val >= t.target) return { label: 'Goal met', cardCls: 'state-gold', fillCls: 'fill-gold', trackCls: '', txtCls: 'status-txt-gold', met: true, minMet: true, goalMet: true, over: false };
  if (hasMin && val >= t.min) return { label: 'Minimum met', cardCls: 'state-optimal', fillCls: 'fill-optimal', trackCls: '', txtCls: 'status-txt-optimal', met: true, minMet: true, goalMet: false, over: false };
  if (val === 0) return { label: 'Not started', cardCls: '', fillCls: 'fill-progress', trackCls: '', txtCls: '', met: false, minMet: false, goalMet: false, over: false };
  return { label: 'In progress', cardCls: '', fillCls: 'fill-progress', trackCls: '', txtCls: '', met: false, minMet: false, goalMet: false, over: false };
}

export function getTrackedWeights() {
  const wtLogs = [...(store.state?.weightLogs || [])]
    .filter(w => Number.isFinite(w.weight) && w.weight > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const p = store.state?.profile || {};
  const currentWeight = wtLogs.length ? wtLogs[wtLogs.length - 1].weight : (Number(p.currentWeight) || 0);
  const startWeight = wtLogs.length ? wtLogs[0].weight : (Number(p.startWeight) || currentWeight);
  return { startWeight, currentWeight, count: wtLogs.length };
}

export function calcMifflin() {
  return calcAutoCaloriePlan();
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
  const pace = calcAutoPace().pace;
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
export function toast(msg, opts = null) {
  const w = document.getElementById('toastWrap');
  if (!w) return;
  const el = document.createElement('div');
  el.className = 'toast';
  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    el.style.transition = 'opacity .22s ease, transform .22s ease';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => { if (el.remove) el.remove(); }, 230);
  };
  if (opts && opts.undoLabel && typeof opts.onUndo === 'function') {
    el.classList.add('toast-with-action');
    const txt = document.createElement('span');
    txt.textContent = msg;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-undo-btn';
    btn.textContent = opts.undoLabel;
    btn.addEventListener('click', () => {
      if (dismissed) return;
      btn.disabled = true;
      dismiss();
      opts.onUndo();
    });
    el.appendChild(txt);
    el.appendChild(btn);
    w.appendChild(el);
    setTimeout(dismiss, 5500);
  } else {
    el.textContent = msg;
    w.appendChild(el);
    setTimeout(dismiss, 1850);
  }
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


// Garmin Watch helpers & analytics
export function getDayGarmin(dateKey) {
  const g = store.state?.days?.[dateKey]?.modules?.garmin;
  return (g && typeof g === 'object') ? g : null;
}

export function getGarminDayList(maxDays = 60, includeToday = true) {
  const todayKey = getLogicalTodayKey();
  const out = [];
  for (let i = maxDays - 1; i >= 0; i--) {
    const dk = shiftDateKey(todayKey, -i);
    if (!includeToday && dk >= todayKey) continue;
    const g = getDayGarmin(dk);
    if (g) out.push({ date: dk, ...g });
  }
  return out;
}

export function calcGarminCalibration() {
  const past = getGarminDayList(42, false).filter(d => Number.isFinite(d.totalCals) && d.totalCals > 500);
  const avgGarminBurn = past.length ? Math.round(past.reduce((a, d) => a + d.totalCals, 0) / past.length) : null;
  const activeDays = past.filter(d => Number.isFinite(d.activeCals) && d.activeCals >= 0);
  const avgActiveBurn = activeDays.length ? Math.round(activeDays.reduce((a, d) => a + d.activeCals, 0) / activeDays.length) : null;
  const ad = calcAdaptiveTdee();
  const personalOffset = (ad.ready && ad.tdee && avgGarminBurn && past.length >= 3) ? (ad.tdee - avgGarminBurn) : null;
  return {
    days: past.length,
    avgGarminBurn,
    avgActiveBurn,
    realTdee: ad.ready ? ad.tdee : null,
    personalOffset,
    ready: personalOffset !== null
  };
}

export function calcGarminStats() {
  const todayKey = getLogicalTodayKey();
  const past30 = getGarminDayList(30, false);
  const past7 = getGarminDayList(7, false);
  const all30 = getGarminDayList(30, true);
  const all7 = getGarminDayList(7, true);

  // NEAT Steps (completed past days only so partial today doesn't look like a drop)
  const st7List = past7.filter(d => Number.isFinite(d.steps) && d.steps > 0);
  const st30List = past30.filter(d => Number.isFinite(d.steps) && d.steps > 0);
  const steps7 = st7List.length ? Math.round(st7List.reduce((a, d) => a + d.steps, 0) / st7List.length) : null;
  const steps30 = st30List.length ? Math.round(st30List.reduce((a, d) => a + d.steps, 0) / st30List.length) : null;
  const neatDropPct = (steps7 !== null && steps30 && st7List.length >= 3 && st30List.length >= 7)
    ? Math.round(((steps7 - steps30) / steps30) * 100)
    : null;

  // Weekly Intensity Minutes (Sun-Sat current week, WHO standard: vigorous counts 2x)
  const todayD = parseDateKey(todayKey);
  const sunKey = shiftDateKey(todayKey, -todayD.getDay());
  let wkMod = 0, wkVig = 0, wkDays = 0;
  for (let i = 0; i <= todayD.getDay(); i++) {
    const dk = shiftDateKey(sunKey, i);
    const g = getDayGarmin(dk);
    if (g && (Number.isFinite(g.modMins) || Number.isFinite(g.vigMins))) {
      wkMod += Number(g.modMins) || 0;
      wkVig += Number(g.vigMins) || 0;
      wkDays++;
    }
  }
  const wkEqMins = wkMod + wkVig * 2;

  // HRV & RHR (includes today since overnight HRV & morning RHR are already recorded for today)
  const hrvAll = all30.filter(d => Number.isFinite(d.hrvAvg) && d.hrvAvg > 0);
  const hrv7List = all7.filter(d => Number.isFinite(d.hrvAvg) && d.hrvAvg > 0);
  const latestHrv = hrvAll.length ? hrvAll[hrvAll.length - 1] : null;
  const hrv7 = hrv7List.length ? Math.round(hrv7List.reduce((a, d) => a + d.hrvAvg, 0) / hrv7List.length) : null;
  const hrv30 = hrvAll.length ? Math.round(hrvAll.reduce((a, d) => a + d.hrvAvg, 0) / hrvAll.length) : null;

  const rhrAll = all30.filter(d => Number.isFinite(d.rhr) && d.rhr > 0);
  const rhr7List = all7.filter(d => Number.isFinite(d.rhr) && d.rhr > 0);
  const latestRhr = rhrAll.length ? rhrAll[rhrAll.length - 1] : null;
  const rhr7 = rhr7List.length ? Math.round(rhr7List.reduce((a, d) => a + d.rhr, 0) / rhr7List.length) : null;
  const rhr30 = rhrAll.length ? Math.round(rhrAll.reduce((a, d) => a + d.rhr, 0) / rhrAll.length) : null;

  // Fuel-to-Recovery (previous day meal timing, fueling status & high-activity fueling vs. next-morning HRV & RHR)
  const lateCutoffM = getLateMealCutoffMins();
  const earlyHrv = [], lateHrv = [], earlyRhr = [], lateRhr = [];
  const underHrv = [], hitHrv = [], overHrv = [], underRhr = [], hitRhr = [], overRhr = [];
  const hiFueledHrv = [], hiUnderHrv = [], hiFueledRhr = [], hiUnderRhr = [];
  const activeSamples = past30.map(x => Number(x.activeCals)).filter(v => Number.isFinite(v) && v > 0);
  const avgAct30 = activeSamples.length ? (activeSamples.reduce((a, b) => a + b, 0) / activeSamples.length) : 450;
  const hiActThresh = Math.max(400, avgAct30 * 1.12);

  for (const d of all30) {
    const hasHrv = Number.isFinite(d.hrvAvg) && d.hrvAvg > 0;
    const hasRhr = Number.isFinite(d.rhr) && d.rhr > 0;
    if (!hasHrv && !hasRhr) continue;
    const prevDk = shiftDateKey(d.date, -1);
    const entries = store.state.days[prevDk]?.modules?.nutrition?.entries || [];
    if (!entries.length) continue;

    let maxMin = -1;
    for (const e of entries) {
      const mins = parseLogicalMins(e.timestamp || e.time);
      if (mins !== null && mins > maxMin) maxMin = mins;
    }
    if (maxMin >= 0) {
      const isLate = maxMin >= lateCutoffM;
      if (hasHrv) (isLate ? lateHrv : earlyHrv).push(d.hrvAvg);
      if (hasRhr) (isLate ? lateRhr : earlyRhr).push(d.rhr);
    }

    const prevTot = calcDayNutrients(prevDk);
    const prevCalT = getEffectiveTarget('calories', prevDk);
    const prevProT = getEffectiveTarget('protein', prevDk);
    const calMin = Number(prevCalT?.min) || Math.round((Number(prevCalT?.target) || 2000) * 0.85);
    const calTgt = Number(prevCalT?.target) || 2000;
    const proMin = Number(prevProT?.min) || 60;
    const prevCal = prevTot.calories || 0;
    const prevPro = prevTot.protein || 0;

    if (prevCal > 300) {
      const isUnder = prevCal < calMin || prevPro < proMin;
      const isOver = prevCal > calTgt * 1.15;
      if (isUnder) {
        if (hasHrv) underHrv.push(d.hrvAvg);
        if (hasRhr) underRhr.push(d.rhr);
      } else if (isOver) {
        if (hasHrv) overHrv.push(d.hrvAvg);
        if (hasRhr) overRhr.push(d.rhr);
      } else {
        if (hasHrv) hitHrv.push(d.hrvAvg);
        if (hasRhr) hitRhr.push(d.rhr);
      }

      const prevG = getDayGarmin(prevDk);
      if (prevG && Number.isFinite(Number(prevG.activeCals)) && Number(prevG.activeCals) >= hiActThresh) {
        if (isUnder) {
          if (hasHrv) hiUnderHrv.push(d.hrvAvg);
          if (hasRhr) hiUnderRhr.push(d.rhr);
        } else {
          if (hasHrv) hiFueledHrv.push(d.hrvAvg);
          if (hasRhr) hiFueledRhr.push(d.rhr);
        }
      }
    }
  }
  const mean = arr => arr.length ? Math.round(arr.reduce((a, v) => a + v, 0) / arr.length) : null;

  return {
    totalSyncedDays: all30.length,
    steps7, steps30, st7Count: st7List.length, st30Count: st30List.length, neatDropPct,
    wkMod, wkVig, wkEqMins, wkDays,
    latestHrv, hrv7, hrv30, hrvCount: hrvAll.length,
    latestRhr, rhr7, rhr30, rhrCount: rhrAll.length,
    lateCutoffM,
    mealCorr: {
      earlyHrv: mean(earlyHrv), lateHrv: mean(lateHrv),
      earlyRhr: mean(earlyRhr), lateRhr: mean(lateRhr),
      earlyN: earlyHrv.length || earlyRhr.length,
      lateN: lateHrv.length || lateRhr.length
    },
    fuelCorr: {
      underHrv: mean(underHrv), hitHrv: mean(hitHrv), overHrv: mean(overHrv),
      underRhr: mean(underRhr), hitRhr: mean(hitRhr), overRhr: mean(overRhr),
      underN: underHrv.length || underRhr.length,
      hitN: hitHrv.length || hitRhr.length,
      overN: overHrv.length || overRhr.length
    },
    activityFuelCorr: {
      fueledHrv: mean(hiFueledHrv), underHrv: mean(hiUnderHrv),
      fueledRhr: mean(hiFueledRhr), underRhr: mean(hiUnderRhr),
      fueledN: hiFueledHrv.length || hiFueledRhr.length,
      underN: hiUnderHrv.length || hiUnderRhr.length,
      hiActThresh: Math.round(hiActThresh)
    }
  };
}

export async function syncGarminData(daysOverride = null) {
  const url = String(store.state?.settings?.garminWorkerUrl || DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const pin = getGarminPin();
  if (!url) throw new Error('Enter your Cloudflare Worker URL in Profile → Settings first.');
  if (!pin) throw new Error('Enter your Sync PIN in Profile → Settings first.');

  const days = Number(daysOverride || store.state?.settings?.garminSyncDays) || 14;
  const resp = await fetch(`${url}/?days=${days}`, {
    method: 'GET',
    headers: { 'X-Sync-Pin': pin }
  });
  let data = null;
  try { data = await resp.json(); } catch (_) {}
  if (!resp.ok || !data || data.error) {
    throw new Error((data && data.error) || `Sync failed (HTTP ${resp.status})`);
  }
  const incoming = data.days || {};
  let merged = 0;
  for (const [dk, g] of Object.entries(incoming)) {
    if (!g || typeof g !== 'object' || !Object.keys(g).length) continue;
    const dayObj = ensureDay(dk);
    dayObj.modules.garmin = { ...(dayObj.modules.garmin || {}), ...g };
    merged++;
  }
  if (!store.state.settings) store.state.settings = defaultSettings();
  store.state.settings.garminLastSync = data.syncedAt || new Date().toISOString();
  saveState();
  store.render(false);
  return { merged, syncedAt: store.state.settings.garminLastSync };
}

export async function saveCloudBackup() {
  const url = String(store.state?.settings?.garminWorkerUrl || DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const user = String(store.state?.settings?.cloudUser || DEFAULT_CLOUD_USER).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const pin = getGarminPin();
  if (!url) throw new Error('Enter your Cloudflare Worker URL in Settings first.');
  if (!user) throw new Error('Enter a Backup Username in Settings first.');
  if (!pin) throw new Error('Enter your Sync PIN in Settings first.');

  const resp = await fetch(`${url}/backup?user=${encodeURIComponent(user)}`, {
    method: 'POST',
    headers: {
      'X-Sync-Pin': pin,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      appVersion: APP_VERSION,
      data: store.state
    })
  });
  let res = null;
  try { res = await resp.json(); } catch (_) {}
  if (!resp.ok || !res || res.error) {
    throw new Error((res && res.error) || `Cloud backup failed (HTTP ${resp.status})`);
  }
  if (!store.state.settings) store.state.settings = defaultSettings();
  store.state.settings.cloudUser = user;
  store.state.settings.garminWorkerUrl = url;
  store.state.settings.cloudLastBackup = res.savedAt || new Date().toISOString();
  saveState();
  return { user: res.user || user, savedAt: store.state.settings.cloudLastBackup, bytes: res.bytes || 0 };
}

export async function restoreCloudBackup() {
  const url = String(store.state?.settings?.garminWorkerUrl || DEFAULT_WORKER_URL).trim().replace(/\/+$/, '');
  const user = String(store.state?.settings?.cloudUser || DEFAULT_CLOUD_USER).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const pin = getGarminPin();
  if (!url) throw new Error('Enter your Cloudflare Worker URL in Settings first.');
  if (!user) throw new Error('Enter a Backup Username in Settings first.');
  if (!pin) throw new Error('Enter your Sync PIN in Settings first.');

  const resp = await fetch(`${url}/backup?user=${encodeURIComponent(user)}`, {
    method: 'GET',
    headers: { 'X-Sync-Pin': pin }
  });
  let res = null;
  try { res = await resp.json(); } catch (_) {}
  if (!resp.ok || !res || res.error) {
    throw new Error((res && res.error) || `Cloud restore failed (HTTP ${resp.status})`);
  }
  const incoming = (res.data && typeof res.data === 'object') ? res.data : res;
  const nextState = normalizeImportedData(incoming);
  nextState.settings.cloudUser = user;
  nextState.settings.garminWorkerUrl = url;
  if (res.savedAt) nextState.settings.cloudLastBackup = res.savedAt;
  store.state = nextState;
  store.currentDate = getLogicalTodayKey();
  const logicalNow = parseDateKey(store.currentDate);
  store.spendYear = logicalNow.getFullYear();
  store.spendMonth = logicalNow.getMonth();
  saveState();
  store.render(true);
  return { user: res.user || user, savedAt: res.savedAt || null, appVersion: res.appVersion || null };
}

// Initialize persisted state and currentDate
store.state = loadState();
store.currentDate = getLogicalTodayKey();


// ==================== PANTRY & SHOPPING LIST ENGINE (v0.6.0) ====================
function roundPantry(n) {
  return Math.max(0, Math.round((Number(n) || 0) * 100) / 100);
}

export function syncLowStockToShoppingList(ingId) {
  const ing = getIngredient(ingId);
  if (!ing) return false;
  const srv = Number(ing.pantryServings) || 0;
  const thresh = Number.isFinite(Number(ing.pantryLowThreshold)) ? Number(ing.pantryLowThreshold) : 2;
  if (srv > thresh) return false;
  if (!Array.isArray(store.state.shoppingList)) store.state.shoppingList = [];
  if (store.state.shoppingList.some(x => x.type === 'ing' && x.ingId === ing.id)) return false;
  store.state.shoppingList.push({
    id: uid('shop'),
    type: 'ing',
    ingId: ing.id,
    containers: 1,
    autoAdded: true,
    addedAt: new Date().toISOString()
  });
  return true;
}

export function adjustIngredientPantry(ingId, deltaServings, autoSync = true) {
  const ing = getIngredient(ingId);
  if (!ing) return;
  const cur = Number(ing.pantryServings) || 0;
  ing.pantryServings = roundPantry(cur + (Number(deltaServings) || 0));
  if (autoSync) syncLowStockToShoppingList(ing.id);
}

// qtyDelta > 0 consumes from pantry; qtyDelta < 0 refunds back to pantry
export function applyEntryPantryDelta(entry, qtyDelta) {
  if (!entry || !entry.foodId || !Number.isFinite(qtyDelta) || qtyDelta === 0) return;
  const food = store.state.foods.find(f => f.id === entry.foodId);
  if (!food || !Array.isArray(food.items)) return;
  for (const it of food.items) {
    const ing = getIngredient(it.ingId);
    if (!ing) continue;
    const srv = calcItemServings(ing, it.amount, it.unit) * qtyDelta;
    if (srv !== 0) {
      adjustIngredientPantry(ing.id, -srv, qtyDelta > 0);
    }
  }
}

export function restockIngredient(ingId, containers = 1, newContainerCost = null) {
  const ing = getIngredient(ingId);
  if (!ing) return 0;
  const qty = Math.max(0.25, Math.round((Number(containers) || 1) * 100) / 100);
  const spc = Number(ing.servingsPerContainer) > 0 ? Number(ing.servingsPerContainer) : 1;
  const addSrv = roundPantry(qty * spc);
  ing.pantryServings = roundPantry((Number(ing.pantryServings) || 0) + addSrv);
  if (newContainerCost !== null && Number.isFinite(Number(newContainerCost)) && Number(newContainerCost) >= 0) {
    ing.containerCost = Math.round(Number(newContainerCost) * 100) / 100;
  }
  return addSrv;
}

export function getFoodPantryStatus(food) {
  if (!food || !Array.isArray(food.items) || food.items.length === 0) {
    return { inStock: false, hasItems: false, missing: [] };
  }
  const missing = [];
  for (const it of food.items) {
    const ing = getIngredient(it.ingId);
    if (!ing) continue;
    const need = calcItemServings(ing, it.amount, it.unit);
    const have = Number(ing.pantryServings) || 0;
    if (have + 1e-6 < need || have <= 0) {
      if (!missing.includes(ing.name)) missing.push(ing.name);
    }
  }
  return { inStock: missing.length === 0, hasItems: true, missing };
}
