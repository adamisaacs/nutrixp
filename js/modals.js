import {
  ALL_UNITS, ICONIFY_FOOD_PREFIXES, ICONS, ICON_PACKS, MEAL_TYPES, NUTRIENTS
} from './constants.js';
import {
  batchFetchSvgs, defaultUnitsPerServing, emptyNutrients, ensureDay, esc, fmtMoney, fmtVal, getCachedSvg, nowTime, openConfirm, renderIcon, saveState, setCachedSvg, store, toast, uid
} from './store.js';
import {
  calcFoodCost, calcFoodNutrients, calcItemNutrients, captureDayStatus, diffDailyFlair, getIngCostPerServing, getIngredient
} from './nutrition.js';
import {
  compressImageFile, deleteIngPhoto, estimateDataUrlBytes, getIngPhoto, renderIngThumb, saveIngPhoto
} from './photos.js';

export function confirmDeleteIngredient(id) {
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
    const photoSnapshot = getIngPhoto(id);
    const affectedSnapshots = store.state.foods
      .filter(f => (f.items || []).some(it => it.ingId === id))
      .map(f => ({ id: f.id, items: JSON.parse(JSON.stringify(f.items || [])) }));
    const builderItemsSnap = JSON.parse(JSON.stringify(store.builderState.items || []));

    store.state.ingredients.splice(ingIdx, 1);
    deleteIngPhoto(id);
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
        if (photoSnapshot) saveIngPhoto(ingSnapshot.id, photoSnapshot);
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

export const DV_4_MAP = {
  vitD:      { dv: 20,   unit: 'mcg', label: 'Vitamin D', dec: 1 },
  calcium:   { dv: 1300, unit: 'mg',  label: 'Calcium',   dec: 0 },
  iron:      { dv: 18,   unit: 'mg',  label: 'Iron',      dec: 1 },
  potassium: { dv: 4700, unit: 'mg',  label: 'Potassium', dec: 0 }
};
export function convertDvToAmount(key, pct) {
  const meta = DV_4_MAP[key];
  const v = Number(pct);
  if (!meta || !Number.isFinite(v) || v <= 0) return 0;
  return Number(((v / 100) * meta.dv).toFixed(meta.dec));
}
export function convertAmountToDv(key, amt) {
  const meta = DV_4_MAP[key];
  const v = Number(amt);
  if (!meta || !Number.isFinite(v) || v <= 0) return 0;
  return Math.round((v / meta.dv) * 1000) / 10;
}

let imDvMode = false;
function syncImDvUI(convertValues = false) {
  const btn = document.getElementById('imDvToggleBtn');
  if (btn) {
    btn.classList.toggle('active', imDvMode);
    btn.setAttribute('aria-pressed', String(imDvMode));
    btn.innerHTML = imDvMode
      ? 'Vit D / Ca / Fe / K: <strong>% DV</strong> → mg'
      : 'Vit D / Ca / Fe / K: <strong>mg</strong> → % DV';
  }
  for (const [key, meta] of Object.entries(DV_4_MAP)) {
    const lbl = document.querySelector(`label[for="im_${key}"]`);
    if (lbl) lbl.textContent = `${meta.label} (${imDvMode ? '% DV' : meta.unit})`;
    if (convertValues) {
      const inp = document.getElementById(`im_${key}`);
      if (inp && inp.value !== '') {
        const raw = Number(inp.value);
        if (Number.isFinite(raw) && raw > 0) {
          inp.value = imDvMode ? convertAmountToDv(key, raw) : convertDvToAmount(key, raw);
        }
      }
    }
  }
}
document.getElementById('imDvToggleBtn')?.addEventListener('click', () => {
  imDvMode = !imDvMode;
  syncImDvUI(true);
});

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

export function openIngModal(editIngId = null, source = 'builder', duplicateFromId = null) {
  const existing = editIngId ? getIngredient(editIngId) : null;
  const dupSrc = (!existing && duplicateFromId) ? getIngredient(duplicateFromId) : null;
  const seed = existing || dupSrc;
  const seedPhoto = seed ? getIngPhoto(seed.id) : null;
  store.ingModalState = {
    editIngId: existing ? existing.id : null,
    allowedUnits: seed ? [...seed.allowedUnits] : ['g'],
    unitsPerServing: seed ? { ...seed.unitsPerServing } : { g: 100 },
    storageLocation: (seed && ['pantry', 'fridge', 'freezer'].includes(seed.storageLocation)) ? seed.storageLocation : null,
    pendingPhoto: dupSrc ? seedPhoto : undefined,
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
  imDvMode = false;
  buildNutrientInputs('imGroupMacro', NUTRIENTS, seed ? seed.nutrients : null);
  syncImDvUI(false);
  syncImPhotoUI();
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

function syncImPhotoUI() {
  const prev = document.getElementById('imPhotoPreview');
  const pickBtn = document.getElementById('imPhotoPickBtn');
  const rmBtn = document.getElementById('imPhotoRemoveBtn');
  const meta = document.getElementById('imPhotoMeta');
  const st = store.ingModalState || {};
  const activeUrl = st.pendingPhoto !== undefined ? st.pendingPhoto : (st.editIngId ? getIngPhoto(st.editIngId) : null);
  if (prev) {
    prev.innerHTML = activeUrl
      ? `<img src="${activeUrl}" alt="Ingredient photo" />`
      : '📷';
    prev.classList.toggle('has-img', !!activeUrl);
  }
  if (pickBtn) pickBtn.textContent = activeUrl ? '📷 Change Photo' : '📷 Add Photo';
  if (rmBtn) rmBtn.classList.toggle('hidden', !activeUrl);
  if (meta) {
    if (activeUrl) {
      const kb = Math.max(1, Math.round(estimateDataUrlBytes(activeUrl) / 1024));
      const fmt = activeUrl.startsWith('data:image/webp') ? 'WebP' : 'JPEG';
      meta.textContent = `${fmt} · ${kb} KB · Stored in IndexedDB`;
    } else {
      meta.textContent = 'Optional · Auto-compressed WebP stored locally';
    }
  }
}

document.getElementById('imPhotoPickBtn')?.addEventListener('click', () => {
  const inp = document.getElementById('imPhotoInput');
  if (inp) { inp.value = ''; inp.click(); }
});
document.getElementById('imPhotoInput')?.addEventListener('change', async ev => {
  const file = ev.target?.files?.[0];
  if (!file) return;
  try {
    const res = await compressImageFile(file, 512, 0.88);
    store.ingModalState.pendingPhoto = res.dataUrl;
    syncImPhotoUI();
  } catch (err) {
    toast(err.message || 'Could not process image');
  }
});
document.getElementById('imPhotoRemoveBtn')?.addEventListener('click', () => {
  store.ingModalState.pendingPhoto = null;
  syncImPhotoUI();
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
  document.querySelectorAll('[data-im-nutr]').forEach(inp => {
    const key = inp.dataset.imNutr;
    const v = Number(inp.value);
    if (!Number.isFinite(v) || v <= 0) { nutrients[key] = 0; return; }
    nutrients[key] = (imDvMode && DV_4_MAP[key]) ? convertDvToAmount(key, v) : v;
  });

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
  if (store.ingModalState.pendingPhoto !== undefined) {
    if (store.ingModalState.pendingPhoto) saveIngPhoto(payload.id, store.ingModalState.pendingPhoto);
    else deleteIngPhoto(payload.id);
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
export function isDirectFood(food) {
  return !!food && (!Array.isArray(food.items) || food.items.length === 0) && (!!food.isDirect || !!food.directNutrients);
}

export function openBuilder(foodId = null) {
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
          <div class="ing-lib-name" style="font-weight:650;">${renderIngThumb(ing.id, 16)}<span>${esc(ing.name)}</span></div>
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
          <div class="sel-ing-name">${ing ? renderIngThumb(ing.id, 16) : ''}<span>${esc(ing ? ing.name : 'Removed')}</span></div>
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
      const idx = store.builderState.items.findIndex(x => x.id === btn.dataset.biDel);
      if (idx < 0) return;
      const removed = JSON.parse(JSON.stringify(store.builderState.items.splice(idx, 1)[0]));
      const ing = getIngredient(removed.ingId);
      const label = ing ? ing.name : 'ingredient';
      renderSelectedIngs();
      toast(`Removed ${label}`, {
        onUndo: () => {
          if (!store.builderState.items.some(x => x.id === removed.id)) {
            store.builderState.items.splice(Math.min(idx, store.builderState.items.length), 0, removed);
            renderSelectedIngs();
            toast(`Restored ${label}`);
          }
        }
      });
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

export function openQuickLogModal(editFoodId = null) {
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
