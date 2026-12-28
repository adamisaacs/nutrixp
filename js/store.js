import {
  APP_THEMES, DEFAULT_CLOUD_USER, DEFAULT_WORKER_URL, NUTRIENTS, STORAGE_KEY, VOL_TO_ML, WEIGHT_TO_G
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
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme.themeColor);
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
store.currentDate = getLogicalTodayKey();
