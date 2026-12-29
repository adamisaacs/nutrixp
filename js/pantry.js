import {
  store, saveState, uid, fmtVal, fmtMoney, esc, toast
} from './store.js';
import {
  getIngredient, getIngCostPerServing, adjustIngredientPantry, syncLowStockToShoppingList, restockIngredient
} from './nutrition.js';
import {
  openIngModal, confirmDeleteIngredient
} from './modals.js';
import {
  getIngPhoto, renderIngThumb
} from './photos.js';

const PANTRY_STOCK_FILTERS = ['in-stock', 'low', 'out', 'on-list'];
const PANTRY_LOC_FILTERS = ['pantry', 'fridge', 'freezer', 'unassigned'];
const PANTRY_FILTER_LABELS = {
  'in-stock': 'In Stock',
  'low': 'Low',
  'out': 'Out',
  'on-list': 'On List',
  'pantry': 'Pantry',
  'fridge': 'Fridge',
  'freezer': 'Freezer',
  'unassigned': 'Unassigned'
};
const STORAGE_BADGE_LABELS = { pantry: 'Pantry', fridge: 'Fridge', freezer: 'Freezer' };

function getActivePantryFilters() {
  const arr = store.state?.ui?.pantryFilters;
  return Array.isArray(arr) ? arr.filter(k => PANTRY_FILTER_LABELS[k]) : [];
}

function formatPantryFilterLabel(filters) {
  if (!filters.length) return 'All';
  if (filters.length === 1) return PANTRY_FILTER_LABELS[filters[0]] || 'Filter';
  return `${filters.length} active`;
}

function matchesPantryFilters(ing, filters) {
  if (!filters.length) return true;
  const srv = Number(ing.pantryServings) || 0;
  const thresh = Number.isFinite(Number(ing.pantryLowThreshold)) ? Number(ing.pantryLowThreshold) : 2;
  const stockSel = filters.filter(f => PANTRY_STOCK_FILTERS.includes(f));
  if (stockSel.length > 0) {
    const stockHit = stockSel.some(f => {
      if (f === 'in-stock') return srv > 0;
      if (f === 'low') return srv <= thresh;
      if (f === 'out') return srv <= 0;
      if (f === 'on-list') return isIngOnShoppingList(ing.id);
      return false;
    });
    if (!stockHit) return false;
  }
  const locSel = filters.filter(f => PANTRY_LOC_FILTERS.includes(f));
  if (locSel.length > 0) {
    const loc = ['pantry', 'fridge', 'freezer'].includes(ing.storageLocation) ? ing.storageLocation : 'unassigned';
    if (!locSel.includes(loc)) return false;
  }
  return true;
}
const expandedPantryIds = new Set(); // tracks which pantry cards have their Adjust drawer open
const pantryFracSign = new Map(); // ingId -> 1 or -1 for the .25/.33/.5/.67/.75 ticker

const FRAC_BUTTONS = [
  { val: 0.25, label: '.25' },
  { val: 0.33, label: '.33' },
  { val: 0.5,  label: '.5'  },
  { val: 0.67, label: '.67' },
  { val: 0.75, label: '.75' }
];

document.querySelectorAll('[data-pantry-subtab]').forEach(btn => {
  btn.addEventListener('click', () => {
    store.pantrySubTab = btn.dataset.pantrySubtab === 'shop' ? 'shop' : 'stock';
    if (store.state && store.state.ui) {
      store.state.ui.pantrySubTab = store.pantrySubTab;
      saveState();
    }
    renderPantryTab();
  });
});

const pantrySearchInput = document.getElementById('pantrySearchInput');
if (pantrySearchInput) {
  pantrySearchInput.addEventListener('input', () => {
    if (store.activeTab === 'pantry') renderPantryStock();
  });
}

const pantryAddIngBtn = document.getElementById('pantryAddIngBtn');
if (pantryAddIngBtn) {
  pantryAddIngBtn.addEventListener('click', () => openIngModal(null, 'pantry'));
}

const PANTRY_SORT_LABELS = {
  'alpha-asc': 'A–Z',
  'low-first': 'Low First',
  'used-desc': 'Used ↓',
  'used-asc':  'Used ↑',
  'srv-asc':   'Servings ↑',
  'srv-desc':  'Servings ↓',
  'cal-desc':  'Calories ↓',
  'cal-asc':   'Calories ↑',
  'pro-desc':  'Protein ↓',
  'cost-asc':  'Cost ↑',
  'cost-desc': 'Cost ↓',
  'recent':    'Recent'
};

function closePantrySortMenu() {
  const menu = document.getElementById('pantrySortMenu');
  const btn = document.getElementById('pantrySortBtn');
  if (menu) menu.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function closePantryFilterMenu() {
  const menu = document.getElementById('pantryFilterMenu');
  const btn = document.getElementById('pantryFilterBtn');
  if (menu) menu.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

const pantryFilterBtn = document.getElementById('pantryFilterBtn');
if (pantryFilterBtn) {
  pantryFilterBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    closePantrySortMenu();
    const menu = document.getElementById('pantryFilterMenu');
    if (!menu) return;
    const isOpen = !menu.classList.contains('hidden');
    menu.classList.toggle('hidden', isOpen);
    ev.currentTarget.setAttribute('aria-expanded', String(!isOpen));
  });
}
document.querySelectorAll('#pantryFilterMenu [data-pantry-filter]').forEach(opt => {
  opt.addEventListener('click', ev => {
    ev.stopPropagation();
    const key = opt.dataset.pantryFilter || 'all';
    if (key === 'all') {
      store.state.ui.pantryFilters = [];
      saveState();
      closePantryFilterMenu();
      renderPantryStock();
      return;
    }
    const cur = new Set(getActivePantryFilters());
    if (cur.has(key)) cur.delete(key);
    else cur.add(key);
    store.state.ui.pantryFilters = [...cur];
    saveState();
    renderPantryStock();
  });
});

const pantrySortBtn = document.getElementById('pantrySortBtn');
if (pantrySortBtn) {
  pantrySortBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    closePantryFilterMenu();
    const menu = document.getElementById('pantrySortMenu');
    if (!menu) return;
    const isOpen = !menu.classList.contains('hidden');
    menu.classList.toggle('hidden', isOpen);
    ev.currentTarget.setAttribute('aria-expanded', String(!isOpen));
  });
}
document.querySelectorAll('#pantrySortMenu [data-pantry-sort]').forEach(opt => {
  opt.addEventListener('click', ev => {
    ev.stopPropagation();
    store.state.ui.pantrySort = opt.dataset.pantrySort || 'low-first';
    saveState();
    closePantrySortMenu();
    renderPantryStock();
  });
});
document.addEventListener('click', ev => {
  if (!ev.target.closest('#pantrySortWrap')) closePantrySortMenu();
  if (!ev.target.closest('#pantryFilterWrap')) closePantryFilterMenu();
});

// Add custom non-food item to Shopping List
const addCustomShopForm = document.getElementById('addCustomShopForm');
if (addCustomShopForm) {
  addCustomShopForm.addEventListener('submit', ev => {
    ev.preventDefault();
    const nameEl = document.getElementById('customShopName');
    const qtyEl = document.getElementById('customShopQty');
    const priceEl = document.getElementById('customShopPrice');
    const name = (nameEl?.value || '').trim();
    if (!name) return;
    const containers = Math.max(0.25, Math.round((Number(qtyEl?.value) || 1) * 100) / 100);
    const rawPrice = priceEl?.value !== '' ? Number(priceEl.value) : null;
    const estPrice = (rawPrice !== null && Number.isFinite(rawPrice) && rawPrice >= 0)
      ? Math.round(rawPrice * 100) / 100
      : null;

    if (!Array.isArray(store.state.shoppingList)) store.state.shoppingList = [];
    store.state.shoppingList.push({
      id: uid('shop'),
      type: 'custom',
      name,
      containers,
      estPrice,
      autoAdded: false,
      addedAt: new Date().toISOString()
    });
    if (nameEl) nameEl.value = '';
    if (qtyEl) qtyEl.value = '1';
    if (priceEl) priceEl.value = '';
    saveState();
    renderPantryTab();
    toast(`Added ${name} to shopping list`);
  });
}

function getShoppingList() {
  if (!Array.isArray(store.state.shoppingList)) store.state.shoppingList = [];
  return store.state.shoppingList;
}

function isIngOnShoppingList(ingId) {
  return getShoppingList().some(x => x.type === 'ing' && x.ingId === ingId);
}

function addIngToShoppingList(ingId) {
  const list = getShoppingList();
  if (list.some(x => x.type === 'ing' && x.ingId === ingId)) return false;
  list.push({
    id: uid('shop'),
    type: 'ing',
    ingId,
    containers: 1,
    autoAdded: false,
    addedAt: new Date().toISOString()
  });
  return true;
}

function calcShoppingTripTotal() {
  let total = 0;
  for (const item of getShoppingList()) {
    const qty = Math.max(0.25, Math.round((Number(item.containers) || 1) * 100) / 100);
    if (item.type === 'ing') {
      const ing = getIngredient(item.ingId);
      const price = ing && Number.isFinite(Number(ing.containerCost)) ? Number(ing.containerCost) : 0;
      total += price * qty;
    } else {
      const price = Number.isFinite(Number(item.estPrice)) ? Number(item.estPrice) : 0;
      total += price * qty;
    }
  }
  return Math.round(total * 100) / 100;
}

export function updatePantryTabBadge() {
  const badge = document.getElementById('pantryTabBadge');
  const count = getShoppingList().length;
  if (badge) {
    badge.textContent = count > 0 ? String(count) : '';
    badge.classList.toggle('hidden', count === 0);
  }
}

function syncPantrySubTabUI() {
  const sub = store.pantrySubTab || store.state?.ui?.pantrySubTab || 'stock';
  store.pantrySubTab = sub;

  const ings = store.state.ingredients || [];
  const shopList = getShoppingList();
  const stockPill = document.getElementById('pantryStockCountPill');
  const shopPill = document.getElementById('pantryShopCountPill');
  if (stockPill) stockPill.textContent = String(ings.length);
  if (shopPill) shopPill.textContent = String(shopList.length);

  document.querySelectorAll('[data-pantry-subtab]').forEach(btn => {
    const on = btn.dataset.pantrySubtab === sub;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  });
  const stockView = document.getElementById('pantryStockView');
  const shopView = document.getElementById('pantryShopView');
  if (stockView) stockView.classList.toggle('hidden', sub !== 'stock');
  if (shopView) shopView.classList.toggle('hidden', sub !== 'shop');
  updatePantryTabBadge();
}

function renderPantryStock() {
  const listEl = document.getElementById('pantryStockGrid');
  if (!listEl) return;

  const q = (document.getElementById('pantrySearchInput')?.value || '').trim().toLowerCase();
  const ings = store.state.ingredients || [];
  const activeFilters = getActivePantryFilters();

  const searchBase = q ? ings.filter(ing => ing.name.toLowerCase().includes(q)) : ings;
  const PANTRY_FILTER_MENU_LABELS = {
    all: 'All Items',
    'in-stock': 'In Stock',
    low: 'Low Stock',
    out: 'Out of Stock',
    'on-list': 'On Shopping List',
    pantry: 'Pantry',
    fridge: 'Refrigerator',
    freezer: 'Freezer',
    unassigned: 'Unassigned Location'
  };
  const countPantryFilter = (k) => {
    if (k === 'all') return searchBase.length;
    let testFilters;
    if (PANTRY_STOCK_FILTERS.includes(k)) {
      testFilters = [...activeFilters.filter(f => !PANTRY_STOCK_FILTERS.includes(f)), k];
    } else {
      testFilters = [...activeFilters.filter(f => !PANTRY_LOC_FILTERS.includes(f)), k];
    }
    return searchBase.filter(ing => matchesPantryFilters(ing, testFilters)).length;
  };

  const pFiltLbl = document.getElementById('pantryFilterLabel');
  if (pFiltLbl) pFiltLbl.textContent = formatPantryFilterLabel(activeFilters);
  const pFiltBtn = document.getElementById('pantryFilterBtn');
  if (pFiltBtn) pFiltBtn.classList.toggle('is-filtered', activeFilters.length > 0);
  document.querySelectorAll('#pantryFilterMenu [data-pantry-filter]').forEach(opt => {
    const k = opt.dataset.pantryFilter;
    const on = k === 'all' ? activeFilters.length === 0 : activeFilters.includes(k);
    opt.classList.toggle('active', on);
    if (opt.getAttribute('role') === 'menuitemcheckbox') opt.setAttribute('aria-checked', String(on));
    const lblSpan = opt.querySelector('span:first-child');
    if (lblSpan && PANTRY_FILTER_MENU_LABELS[k]) {
      lblSpan.textContent = `${PANTRY_FILTER_MENU_LABELS[k]} (${countPantryFilter(k)})`;
    }
  });

  if (ings.length === 0) {
    listEl.innerHTML = `<div class="pantry-empty">No ingredients saved yet. Click <strong>+ Add Ingredient</strong> to start your pantry.</div>`;
    return;
  }

  // Count how many saved foods use each ingredient
  const usage = {};
  for (const f of (store.state.foods || [])) {
    const seen = new Set();
    for (const it of (f.items || [])) {
      if (!seen.has(it.ingId)) {
        seen.add(it.ingId);
        usage[it.ingId] = (usage[it.ingId] || 0) + 1;
      }
    }
  }

  let withIdx = ings
    .map((ing, idx) => ({ ing, idx }))
    .filter(({ ing }) => {
      if (q && !ing.name.toLowerCase().includes(q)) return false;
      return matchesPantryFilters(ing, activeFilters);
    });

  const pSort = store.state?.ui?.pantrySort || 'alpha-asc';
  const pSortLbl = document.getElementById('pantrySortLabel');
  if (pSortLbl) pSortLbl.textContent = PANTRY_SORT_LABELS[pSort] || 'A–Z';
  document.querySelectorAll('#pantrySortMenu [data-pantry-sort]').forEach(opt => {
    opt.classList.toggle('active', opt.dataset.pantrySort === pSort);
  });

  withIdx.sort((aObj, bObj) => {
    const a = aObj.ing, b = bObj.ing;
    const aSrv = Number(a.pantryServings) || 0;
    const bSrv = Number(b.pantryServings) || 0;
    if (pSort === 'alpha-asc') return a.name.localeCompare(b.name);
    if (pSort === 'used-desc') return ((usage[b.id] || 0) - (usage[a.id] || 0)) || a.name.localeCompare(b.name);
    if (pSort === 'used-asc')  return ((usage[a.id] || 0) - (usage[b.id] || 0)) || a.name.localeCompare(b.name);
    if (pSort === 'srv-asc')   return (aSrv - bSrv) || a.name.localeCompare(b.name);
    if (pSort === 'srv-desc')  return (bSrv - aSrv) || a.name.localeCompare(b.name);
    if (pSort === 'cal-desc')  return ((Number(b.nutrients?.calories) || 0) - (Number(a.nutrients?.calories) || 0)) || a.name.localeCompare(b.name);
    if (pSort === 'cal-asc')   return ((Number(a.nutrients?.calories) || 0) - (Number(b.nutrients?.calories) || 0)) || a.name.localeCompare(b.name);
    if (pSort === 'pro-desc')  return ((Number(b.nutrients?.protein) || 0) - (Number(a.nutrients?.protein) || 0)) || a.name.localeCompare(b.name);
    if (pSort === 'cost-asc')  return (getIngCostPerServing(a) - getIngCostPerServing(b)) || a.name.localeCompare(b.name);
    if (pSort === 'cost-desc') return (getIngCostPerServing(b) - getIngCostPerServing(a)) || a.name.localeCompare(b.name);
    if (pSort === 'recent')    return bObj.idx - aObj.idx;
    const aLow = aSrv <= (Number.isFinite(Number(a.pantryLowThreshold)) ? Number(a.pantryLowThreshold) : 2) ? 0 : 1;
    const bLow = bSrv <= (Number.isFinite(Number(b.pantryLowThreshold)) ? Number(b.pantryLowThreshold) : 2) ? 0 : 1;
    if (aLow !== bLow) return aLow - bLow;
    return a.name.localeCompare(b.name);
  });

  const items = withIdx.map(x => x.ing);
  if (items.length === 0) {
    const emptyMsg = q
      ? `No ingredients match "${esc(q)}" with your active filters.`
      : (activeFilters.length === 1 && activeFilters[0] === 'low'
        ? 'Nothing is low right now — pantry is stocked!'
        : 'No pantry items match your active filters.');
    listEl.innerHTML = `<div class="pantry-empty">${emptyMsg}</div>`;
    return;
  }

  listEl.innerHTML = items.map(ing => {
    const srv = Math.max(0, Math.round((Number(ing.pantryServings) || 0) * 100) / 100);
    const thresh = Number.isFinite(Number(ing.pantryLowThreshold)) ? Number(ing.pantryLowThreshold) : 2;
    const spc = Number(ing.servingsPerContainer) > 0 ? Number(ing.servingsPerContainer) : 0;
    const conts = spc > 0 ? Math.round((srv / spc) * 100) / 100 : null;
    const isOut = srv <= 0;
    const isLow = srv <= thresh;
    const onList = isIngOnShoppingList(ing.id);
    const isOpen = expandedPantryIds.has(ing.id);
    const sign = pantryFracSign.get(ing.id) || 1;
    const signChar = sign > 0 ? '+' : '−';
    const cps = getIngCostPerServing(ing);
    const usedCount = usage[ing.id] || 0;
    const units = Array.isArray(ing.allowedUnits) && ing.allowedUnits.length ? ing.allowedUnits : [ing.baseUnit || 'srv'];
    const proVal = Number(ing.nutrients?.protein) || 0;

    const statusCls = isOut ? 'pantry-out' : (isLow ? 'pantry-low' : 'pantry-ok');
    const statusLabel = isOut ? 'Out' : (isLow ? 'Low' : 'In Stock');
    const statusPillCls = isOut ? 'pantry-status-out' : (isLow ? 'pantry-status-low' : 'pantry-status-ok');
    const locBadge = STORAGE_BADGE_LABELS[ing.storageLocation] ? ` · <span class="pantry-loc-tag loc-${ing.storageLocation}">${STORAGE_BADGE_LABELS[ing.storageLocation]}</span>` : '';
    const unitMeta = `Base: ${fmtVal(ing.baseAmt || 1, 2)} ${esc(ing.baseUnit || 'srv')}${spc > 0 ? ` · ${fmtVal(spc, 1)} srv/cont` : ''}${locBadge}`;

    const contDisplay = conts !== null ? fmtVal(conts, 2) : '—';
    const srvDisplay = fmtVal(srv, 2);

    const drawerHtml = isOpen ? `
      <div class="pantry-adjust-drawer">
        ${spc > 0 ? `
          <div class="pantry-adj-row">
            <span class="pantry-adj-label">Containers</span>
            <div class="pantry-adj-btns">
              <button type="button" class="pantry-adj-btn neg" data-pantry-delta="-${spc}" data-ing-id="${ing.id}">−1</button>
              <button type="button" class="pantry-adj-btn pos" data-pantry-delta="${spc}" data-ing-id="${ing.id}">+1</button>
            </div>
          </div>
        ` : ''}
        <div class="pantry-adj-row">
          <span class="pantry-adj-label">Servings</span>
          <div class="pantry-adj-btns">
            <button type="button" class="pantry-adj-btn neg" data-pantry-delta="-1" data-ing-id="${ing.id}">−1</button>
            <input class="pantry-srv-input num" type="number" step="any" inputmode="decimal" min="0" value="${srvDisplay}" data-pantry-set="${ing.id}" aria-label="Exact servings" />
            <button type="button" class="pantry-adj-btn pos" data-pantry-delta="1" data-ing-id="${ing.id}">+1</button>
          </div>
        </div>
        <div class="pantry-adj-row pantry-frac-row">
          <button type="button" class="pantry-sign-toggle ${sign > 0 ? 'pos' : 'neg'}" data-pantry-sign="${ing.id}" title="Toggle add/subtract for fraction buttons">${sign > 0 ? '+ Add' : '− Sub'}</button>
          <div class="pantry-frac-btns">
            ${FRAC_BUTTONS.map(fb => `<button type="button" class="pantry-frac-btn ${sign > 0 ? 'pos' : 'neg'} num" data-pantry-delta="${sign * fb.val}" data-ing-id="${ing.id}">${signChar}${fb.label}</button>`).join('')}
          </div>
        </div>
        <div class="pantry-adj-foot">
          <div class="pantry-thresh-wrap">
            <span>Low alert ≤</span>
            <input class="pantry-thresh-input num" type="number" step="any" inputmode="decimal" min="0" value="${fmtVal(thresh, 2)}" data-pantry-thresh="${ing.id}" aria-label="Low stock threshold in servings" />
            <span>servings</span>
          </div>
        </div>
      </div>
    ` : '';

    return `
      <div class="pantry-card pantry-card-qol ${statusCls}">
        <div class="pantry-qol-top">
          <div class="pantry-qol-title-wrap">
            <div class="pantry-card-name">${renderIngThumb(ing.id, 26)}<span>${esc(ing.name)}</span></div>
            <div class="pantry-card-sub num">${unitMeta}</div>
          </div>
          <div class="pantry-qol-head-right">
            <span class="pantry-status-pill ${statusPillCls}">${statusLabel}</span>
            <div class="pantry-ing-btns">
              <button type="button" class="icon-btn pantry-ing-ibtn" data-pantry-dup="${ing.id}" title="Duplicate ingredient" aria-label="Duplicate ${esc(ing.name)}">
                <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </button>
              <button type="button" class="icon-btn pantry-ing-ibtn" data-pantry-edit="${ing.id}" title="Edit ingredient" aria-label="Edit ${esc(ing.name)}">
                <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
              </button>
              <button type="button" class="icon-btn pantry-ing-ibtn del" data-pantry-del="${ing.id}" title="Delete ingredient" aria-label="Delete ${esc(ing.name)}">
                <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
              </button>
            </div>
          </div>
        </div>

        <div class="pantry-ing-meta num">
          ${Number(ing.containerCost) > 0 ? `<span class="pantry-meta-pill cost">${fmtMoney(ing.containerCost)}/cont</span>` : ''}
          ${cps > 0 ? `<span class="pantry-meta-pill serv">${fmtMoney(cps)}/serv</span>` : ''}
          <span class="pantry-meta-pill used">${usedCount} ${usedCount === 1 ? 'food' : 'foods'}</span>
        </div>
        <div class="pantry-units-line" title="Allowed units: ${esc(units.join(', '))}">Units: ${esc(units.join(', '))}</div>

        <div class="pantry-counts-row">
          <div class="pantry-count-box">
            <div class="pantry-count-val num">${contDisplay}</div>
            <div class="pantry-count-lbl">Containers</div>
          </div>
          <div class="pantry-count-box">
            <div class="pantry-count-val num">${srvDisplay}</div>
            <div class="pantry-count-lbl">Servings</div>
          </div>
        </div>

        <div class="pantry-qol-actions">
          ${onList
            ? `<span class="pantry-onlist-pill">✓ On List</span>`
            : `<button type="button" class="pantry-action-btn" data-pantry-tolist="${ing.id}">+ List</button>`}
          <button type="button" class="pantry-action-btn pantry-zero-action" data-pantry-zero="${ing.id}" title="Mark empty & add to Shopping List">0 Out</button>
          <button type="button" class="pantry-action-btn pantry-expand-btn${isOpen ? ' open' : ''}" data-pantry-toggle="${ing.id}" aria-expanded="${String(isOpen)}">Adjust ${isOpen ? '▴' : '▾'}</button>
        </div>

        ${drawerHtml}
      </div>
    `;
  }).join('');

  // Expand / collapse adjust drawer
  listEl.querySelectorAll('[data-pantry-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.pantryToggle;
      if (expandedPantryIds.has(id)) expandedPantryIds.delete(id);
      else expandedPantryIds.add(id);
      renderPantryStock();
    });
  });

  // Toggle + / - mode for fraction ticker
  listEl.querySelectorAll('[data-pantry-sign]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.pantrySign;
      pantryFracSign.set(id, (pantryFracSign.get(id) || 1) > 0 ? -1 : 1);
      renderPantryStock();
    });
  });

  // Quick +/- container, serving, and fraction buttons
  listEl.querySelectorAll('[data-pantry-delta]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ingId;
      const delta = Number(btn.dataset.pantryDelta) || 0;
      adjustIngredientPantry(id, delta, delta < 0);
      saveState();
      renderPantryTab();
    });
  });

  listEl.querySelectorAll('[data-pantry-set]').forEach(inp => {
    inp.addEventListener('change', () => {
      const ing = getIngredient(inp.dataset.pantrySet);
      if (!ing) return;
      const val = Math.max(0, Math.round((Number(inp.value) || 0) * 100) / 100);
      ing.pantryServings = val;
      syncLowStockToShoppingList(ing.id);
      saveState();
      renderPantryTab();
    });
  });

  listEl.querySelectorAll('[data-pantry-zero]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ing = getIngredient(btn.dataset.pantryZero);
      if (!ing) return;
      const prevSrv = Number(ing.pantryServings) || 0;
      const wasOnList = isIngOnShoppingList(ing.id);
      ing.pantryServings = 0;
      const added = addIngToShoppingList(ing.id);
      saveState();
      renderPantryTab();
      toast(`${ing.name} set to 0${added ? ' · Added to list' : ''}`, {
        undoLabel: 'Undo',
        onUndo: () => {
          ing.pantryServings = prevSrv;
          if (!wasOnList) {
            store.state.shoppingList = getShoppingList().filter(x => !(x.type === 'ing' && x.ingId === ing.id));
          }
          saveState();
          renderPantryTab();
        }
      });
    });
  });

  listEl.querySelectorAll('[data-pantry-thresh]').forEach(inp => {
    inp.addEventListener('change', () => {
      const ing = getIngredient(inp.dataset.pantryThresh);
      if (!ing) return;
      ing.pantryLowThreshold = Math.max(0, Math.round((Number(inp.value) || 0) * 100) / 100);
      syncLowStockToShoppingList(ing.id);
      saveState();
      renderPantryTab();
    });
  });

  listEl.querySelectorAll('[data-pantry-tolist]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ing = getIngredient(btn.dataset.pantryTolist);
      if (!ing) return;
      addIngToShoppingList(ing.id);
      saveState();
      renderPantryTab();
      toast(`Added ${ing.name} to Shopping List`);
    });
  });

  listEl.querySelectorAll('[data-pantry-dup]').forEach(btn =>
    btn.addEventListener('click', () => openIngModal(null, 'pantry', btn.dataset.pantryDup))
  );
  listEl.querySelectorAll('[data-pantry-edit]').forEach(btn =>
    btn.addEventListener('click', () => openIngModal(btn.dataset.pantryEdit, 'pantry'))
  );
  listEl.querySelectorAll('[data-pantry-del]').forEach(btn =>
    btn.addEventListener('click', () => confirmDeleteIngredient(btn.dataset.pantryDel))
  );
}

export const shopPhotoBackdrop = document.getElementById('shopPhotoBackdrop');
export function closeShopPhoto() {
  if (shopPhotoBackdrop) shopPhotoBackdrop.classList.remove('open');
}
document.getElementById('closeShopPhotoBtn')?.addEventListener('click', closeShopPhoto);
document.getElementById('okShopPhotoBtn')?.addEventListener('click', closeShopPhoto);
shopPhotoBackdrop?.addEventListener('click', ev => { if (ev.target === shopPhotoBackdrop) closeShopPhoto(); });

function openShopPhoto(ingId, subInfo = '') {
  const ing = getIngredient(ingId);
  const src = getIngPhoto(ingId);
  if (!ing || !src || !shopPhotoBackdrop) return;
  const titleEl = document.getElementById('shopPhotoTitle');
  const subEl = document.getElementById('shopPhotoSub');
  const imgEl = document.getElementById('shopPhotoImg');
  if (titleEl) titleEl.textContent = ing.name;
  if (subEl) subEl.innerHTML = subInfo;
  if (imgEl) { imgEl.src = src; imgEl.alt = ing.name; }
  shopPhotoBackdrop.classList.add('open');
}

let openShopFracId = null;
document.addEventListener('click', ev => {
  if (openShopFracId && !ev.target.closest('.shop-frac-wrap')) {
    openShopFracId = null;
    renderShoppingList();
  }
});

function renderShoppingList() {
  const listEl = document.getElementById('pantryShopList');
  const totalEl = document.getElementById('shopEstTotalPill');
  const countEl = document.getElementById('shopEstCountText');
  if (!listEl) return;

  // Prune any orphaned ingredient entries whose ingredient was deleted
  const raw = getShoppingList();
  const list = raw.filter(item => item.type !== 'ing' || !!getIngredient(item.ingId));
  if (list.length !== raw.length) {
    store.state.shoppingList = list;
    saveState();
  }

  const tripTotal = calcShoppingTripTotal();
  if (totalEl) totalEl.textContent = fmtMoney(tripTotal);
  if (countEl) countEl.textContent = `${list.length} ${list.length === 1 ? 'item' : 'items'}`;

  if (list.length === 0) {
    listEl.innerHTML = `<div class="pantry-empty">Your shopping list is clear. Items automatically appear here when pantry stock hits your low threshold, or add a one-off item above.</div>`;
    return;
  }

  listEl.innerHTML = list.map(item => {
    const qty = Math.max(0.25, Math.round((Number(item.containers) || 1) * 100) / 100);
    if (item.type === 'ing') {
      const ing = getIngredient(item.ingId);
      const spc = Number(ing.servingsPerContainer) > 0 ? Number(ing.servingsPerContainer) : 1;
      const totalSrv = Math.round(spc * qty * 100) / 100;
      const price = Number.isFinite(Number(ing.containerCost)) ? Number(ing.containerCost) : '';
      const srv = Number(ing.pantryServings) || 0;
      const thresh = Number.isFinite(Number(ing.pantryLowThreshold)) ? Number(ing.pantryLowThreshold) : 2;
      const stockTag = srv <= 0
        ? ' · <span class="shop-stock-zero">0 stock</span>'
        : (srv <= thresh || item.autoAdded)
          ? ' · <span class="shop-stock-low">low stock</span>'
          : '';
      const subText = `${fmtVal(totalSrv, 2)} srv total${stockTag}`;
      const hasPhoto = !!getIngPhoto(ing.id);
      const thumbHtml = renderIngThumb(ing.id, 26);
      return `
        <div class="shop-row">
          <button type="button" class="shop-check-btn" data-shop-check="${item.id}" aria-label="Check off ${esc(ing.name)}" title="Check off & restock pantry"></button>
          <div class="shop-row-main${hasPhoto ? ' has-photo' : ''}"${hasPhoto ? ` data-shop-photo="${ing.id}" data-shop-photo-sub="${esc(subText)}" role="button" tabindex="0" title="Tap to view larger ingredient photo"` : ''}>
            <div class="shop-row-name">${thumbHtml}<span>${esc(ing.name)}</span></div>
            <div class="shop-row-sub num">${subText}</div>
          </div>
          <div class="shop-row-right">
            <div class="shop-qty-wrap">
              <button type="button" class="log-qty-btn" data-shop-qty="-1" data-shop-id="${item.id}" title="Decrease 1 container">−</button>
              <input class="shop-qty-input num" type="number" step="any" inputmode="decimal" min="0.25" value="${fmtVal(qty, 2)}" data-shop-qty-set="${item.id}" aria-label="Containers" />
              <button type="button" class="log-qty-btn" data-shop-qty="1" data-shop-id="${item.id}" title="Increase 1 container">+</button>
            </div>
            <div class="shop-frac-wrap">
              <button type="button" class="shop-frac-btn${openShopFracId === item.id ? ' active' : ''}" data-shop-frac-toggle="${item.id}" aria-expanded="${String(openShopFracId === item.id)}" title="Fractional adjust (±¼, ±½)">±</button>
              <div class="shop-frac-pop${openShopFracId === item.id ? '' : ' hidden'}" role="menu">
                <button type="button" class="shop-frac-opt neg num" data-shop-qty="-0.5" data-shop-id="${item.id}" title="Subtract ½">−½</button>
                <button type="button" class="shop-frac-opt neg num" data-shop-qty="-0.25" data-shop-id="${item.id}" title="Subtract ¼">−¼</button>
                <button type="button" class="shop-frac-opt pos num" data-shop-qty="0.25" data-shop-id="${item.id}" title="Add ¼">+¼</button>
                <button type="button" class="shop-frac-opt pos num" data-shop-qty="0.5" data-shop-id="${item.id}" title="Add ½">+½</button>
              </div>
            </div>
            <label class="shop-price-wrap" title="Container price (updates Spending too)">
              <span>$</span>
              <input class="shop-price-input num" type="number" step="any" inputmode="decimal" min="0" placeholder="0.00" value="${price !== '' ? Number(price).toFixed(2) : ''}" data-shop-price="${item.id}" aria-label="Price per container" />
            </label>
            <button type="button" class="stamp-del" data-shop-del="${item.id}" title="Remove from list" style="font-size:15px;padding:0 2px;">×</button>
          </div>
        </div>
      `;
    } else {
      const price = (item.estPrice !== null && item.estPrice !== undefined && Number.isFinite(Number(item.estPrice)))
        ? Number(item.estPrice) : '';
      return `
        <div class="shop-row">
          <button type="button" class="shop-check-btn" data-shop-check="${item.id}" aria-label="Check off ${esc(item.name)}" title="Check off item"></button>
          <div class="shop-row-main">
            <div class="shop-row-name">${esc(item.name)} <span class="quick-badge">one-off</span></div>
          </div>
          <div class="shop-row-right">
            <div class="shop-qty-wrap">
              <button type="button" class="log-qty-btn" data-shop-qty="-1" data-shop-id="${item.id}" title="Decrease 1">−</button>
              <input class="shop-qty-input num" type="number" step="any" inputmode="decimal" min="0.25" value="${fmtVal(qty, 2)}" data-shop-qty-set="${item.id}" aria-label="Quantity" />
              <button type="button" class="log-qty-btn" data-shop-qty="1" data-shop-id="${item.id}" title="Increase 1">+</button>
            </div>
            <div class="shop-frac-wrap">
              <button type="button" class="shop-frac-btn${openShopFracId === item.id ? ' active' : ''}" data-shop-frac-toggle="${item.id}" aria-expanded="${String(openShopFracId === item.id)}" title="Fractional adjust (±¼, ±½)">±</button>
              <div class="shop-frac-pop${openShopFracId === item.id ? '' : ' hidden'}" role="menu">
                <button type="button" class="shop-frac-opt neg num" data-shop-qty="-0.5" data-shop-id="${item.id}" title="Subtract ½">−½</button>
                <button type="button" class="shop-frac-opt neg num" data-shop-qty="-0.25" data-shop-id="${item.id}" title="Subtract ¼">−¼</button>
                <button type="button" class="shop-frac-opt pos num" data-shop-qty="0.25" data-shop-id="${item.id}" title="Add ¼">+¼</button>
                <button type="button" class="shop-frac-opt pos num" data-shop-qty="0.5" data-shop-id="${item.id}" title="Add ½">+½</button>
              </div>
            </div>
            <label class="shop-price-wrap" title="Estimated unit price">
              <span>$</span>
              <input class="shop-price-input num" type="number" step="any" inputmode="decimal" min="0" placeholder="0.00" value="${price !== '' ? Number(price).toFixed(2) : ''}" data-shop-price="${item.id}" aria-label="Estimated price" />
            </label>
            <button type="button" class="stamp-del" data-shop-del="${item.id}" title="Remove from list" style="font-size:15px;padding:0 2px;">×</button>
          </div>
        </div>
      `;
    }
  }).join('');

  // Tap-to-expand ingredient photo in Shopping List
  listEl.querySelectorAll('[data-shop-photo]').forEach(el => {
    const open = () => openShopPhoto(el.dataset.shopPhoto, el.dataset.shopPhotoSub || '');
    el.addEventListener('click', open);
    el.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
  });

  // Check-off handler (restocks pantry + Undo toast)
  listEl.querySelectorAll('[data-shop-check]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.shopCheck;
      const idx = getShoppingList().findIndex(x => x.id === id);
      if (idx === -1) return;
      const item = store.state.shoppingList[idx];
      const snapshotItem = { ...item };
      store.state.shoppingList.splice(idx, 1);

      if (item.type === 'ing') {
        const ing = getIngredient(item.ingId);
        if (!ing) { saveState(); renderPantryTab(); return; }
        const prevSrv = Number(ing.pantryServings) || 0;
        const qty = Math.max(0.25, Math.round((Number(item.containers) || 1) * 100) / 100);
        const addedSrv = restockIngredient(ing.id, qty);
        saveState();
        renderPantryTab();
        toast(`Restocked ${ing.name} (+${addedSrv.toFixed(2)} srv)`, {
          undoLabel: 'Undo',
          onUndo: () => {
            ing.pantryServings = prevSrv;
            store.state.shoppingList.splice(Math.min(idx, store.state.shoppingList.length), 0, snapshotItem);
            saveState();
            renderPantryTab();
          }
        });
      } else {
        saveState();
        renderPantryTab();
        toast(`Checked off ${item.name}`, {
          undoLabel: 'Undo',
          onUndo: () => {
            store.state.shoppingList.splice(Math.min(idx, store.state.shoppingList.length), 0, snapshotItem);
            saveState();
            renderPantryTab();
          }
        });
      }
    });
  });

  // Toggle fractional ± popover
  listEl.querySelectorAll('[data-shop-frac-toggle]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      const id = btn.dataset.shopFracToggle;
      openShopFracId = (openShopFracId === id) ? null : id;
      renderShoppingList();
    });
  });

  // Container qty stepper (±1 default + ±¼ / ±½ fractional popover)
  listEl.querySelectorAll('[data-shop-qty]').forEach(btn => {
    btn.addEventListener('click', ev => {
      if (btn.classList.contains('shop-frac-opt')) ev.stopPropagation();
      const item = getShoppingList().find(x => x.id === btn.dataset.shopId);
      if (!item) return;
      const cur = Math.max(0.25, Number(item.containers) || 1);
      const next = Math.max(0.25, Math.round((cur + Number(btn.dataset.shopQty)) * 100) / 100);
      item.containers = next;
      saveState();
      renderShoppingList();
    });
  });

  // Direct decimal container qty input
  listEl.querySelectorAll('[data-shop-qty-set]').forEach(inp => {
    inp.addEventListener('change', () => {
      const item = getShoppingList().find(x => x.id === inp.dataset.shopQtySet);
      if (!item) return;
      const next = Math.max(0.25, Math.round((Number(inp.value) || 0.25) * 100) / 100);
      item.containers = next;
      saveState();
      renderShoppingList();
    });
  });

  // Inline price update (syncs to ing.containerCost & updates trip total immediately!)
  listEl.querySelectorAll('[data-shop-price]').forEach(inp => {
    inp.addEventListener('change', () => {
      const item = getShoppingList().find(x => x.id === inp.dataset.shopPrice);
      if (!item) return;
      const val = inp.value === '' ? null : Math.max(0, Math.round((Number(inp.value) || 0) * 100) / 100);
      if (item.type === 'ing') {
        const ing = getIngredient(item.ingId);
        if (ing) {
          ing.containerCost = val;
          saveState();
          renderShoppingList();
          if (val !== null) toast(`Updated ${ing.name} price to ${fmtMoney(val)}`);
        }
      } else {
        item.estPrice = val;
        saveState();
        renderShoppingList();
      }
    });
  });

  // Dismiss without restocking
  listEl.querySelectorAll('[data-shop-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.shopDel;
      const idx = getShoppingList().findIndex(x => x.id === id);
      if (idx === -1) return;
      const removed = store.state.shoppingList.splice(idx, 1)[0];
      saveState();
      renderPantryTab();
      toast('Removed from shopping list', {
        undoLabel: 'Undo',
        onUndo: () => {
          store.state.shoppingList.splice(Math.min(idx, store.state.shoppingList.length), 0, removed);
          saveState();
          renderPantryTab();
        }
      });
    });
  });
}

export function renderPantryTab() {
  syncPantrySubTabUI();
  if (store.pantrySubTab === 'shop') {
    renderShoppingList();
  } else {
    renderPantryStock();
  }
}
