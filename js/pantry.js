import {
  store, saveState, uid, fmtVal, fmtMoney, esc,
  getIngredient, adjustIngredientPantry, syncLowStockToShoppingList,
  restockIngredient, toast
} from './store.js';

let pantryFilter = 'all'; // 'all' | 'low'

// Kitchen fraction ladder per whole unit: 0, .25, .33, .50, .67, .75
const FRAC_STOPS = [0, 0.25, 0.33, 0.5, 0.67, 0.75];

export function stepPantryFraction(current, dir) {
  const cur = Math.max(0, Math.round((Number(current) || 0) * 100) / 100);
  const eps = 0.005;
  const base = Math.floor(cur);
  if (dir > 0) {
    for (let b = base; b <= base + 1; b++) {
      for (const s of FRAC_STOPS) {
        const cand = Math.round((b + s) * 100) / 100;
        if (cand > cur + eps) return cand;
      }
    }
    return Math.round((base + 1) * 100) / 100;
  } else {
    if (cur <= eps) return 0;
    for (let b = base; b >= Math.max(0, base - 1); b--) {
      for (let i = FRAC_STOPS.length - 1; i >= 0; i--) {
        const cand = Math.round((b + FRAC_STOPS[i]) * 100) / 100;
        if (cand < cur - eps) return Math.max(0, cand);
      }
    }
    return 0;
  }
}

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

document.querySelectorAll('[data-pantry-filter]').forEach(btn => {
  btn.addEventListener('click', () => {
    pantryFilter = btn.dataset.pantryFilter === 'low' ? 'low' : 'all';
    renderPantryStock();
  });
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
  const lowCount = ings.filter(ing => (Number(ing.pantryServings) || 0) <= (Number(ing.pantryLowThreshold ?? 2))).length;

  document.querySelectorAll('[data-pantry-filter]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.pantryFilter === pantryFilter);
  });
  const lowBtn = document.getElementById('pantryLowFilterBtn');
  if (lowBtn) lowBtn.textContent = `Low (${lowCount})`;

  if (ings.length === 0) {
    listEl.innerHTML = `<div class="pantry-empty">No ingredients in your library yet. Add ingredients in <strong>Foods → Ingredients Library</strong> and they'll show up here automatically.</div>`;
    return;
  }

  let items = ings.filter(ing => {
    if (q && !ing.name.toLowerCase().includes(q)) return false;
    if (pantryFilter === 'low') {
      const thresh = Number.isFinite(Number(ing.pantryLowThreshold)) ? Number(ing.pantryLowThreshold) : 2;
      return (Number(ing.pantryServings) || 0) <= thresh;
    }
    return true;
  });

  // Sort: out-of-stock / low-stock first, then A–Z
  items.sort((a, b) => {
    const aSrv = Number(a.pantryServings) || 0;
    const bSrv = Number(b.pantryServings) || 0;
    const aLow = aSrv <= (Number.isFinite(Number(a.pantryLowThreshold)) ? Number(a.pantryLowThreshold) : 2) ? 0 : 1;
    const bLow = bSrv <= (Number.isFinite(Number(b.pantryLowThreshold)) ? Number(b.pantryLowThreshold) : 2) ? 0 : 1;
    if (aLow !== bLow) return aLow - bLow;
    return a.name.localeCompare(b.name);
  });

  if (items.length === 0) {
    listEl.innerHTML = `<div class="pantry-empty">${pantryFilter === 'low' ? 'Nothing is low right now — pantry is stocked!' : `No ingredients match "${esc(q)}".`}</div>`;
    return;
  }

  listEl.innerHTML = items.map(ing => {
    const srv = Math.max(0, Math.round((Number(ing.pantryServings) || 0) * 100) / 100);
    const thresh = Number.isFinite(Number(ing.pantryLowThreshold)) ? Number(ing.pantryLowThreshold) : 2;
    const spc = Number(ing.servingsPerContainer) > 0 ? Number(ing.servingsPerContainer) : 0;
    const halfSpc = spc > 1 ? Math.round((spc / 2) * 100) / 100 : 0;
    const conts = spc > 0 ? (srv / spc) : null;
    const isOut = srv <= 0;
    const isLow = srv <= thresh;
    const onList = isIngOnShoppingList(ing.id);
    const statusCls = isOut ? 'pantry-out' : (isLow ? 'pantry-low' : 'pantry-ok');
    const contMeta = conts !== null ? ` · ${conts.toFixed(2)} cont` : '';
    const unitMeta = `${fmtVal(ing.baseAmt || 1, 2)} ${esc(ing.baseUnit || 'srv')}/srv`;

    const quickRow = spc > 1 ? `
        <div class="pantry-quick-row">
          <button type="button" class="pantry-quick-btn neg" data-pantry-delta="-${spc}" data-ing-id="${ing.id}" title="Remove 1 full container">−${fmtVal(spc, 1)}srv</button>
          <button type="button" class="pantry-quick-btn neg" data-pantry-delta="-${halfSpc}" data-ing-id="${ing.id}" title="Remove half container">−${fmtVal(halfSpc, 1)}srv</button>
          <button type="button" class="pantry-quick-btn pos" data-pantry-delta="${halfSpc}" data-ing-id="${ing.id}" title="Add half container">+${fmtVal(halfSpc, 1)}srv</button>
          <button type="button" class="pantry-quick-btn pos" data-pantry-delta="${spc}" data-ing-id="${ing.id}" title="Add 1 full container">+${fmtVal(spc, 1)}srv</button>
        </div>` : '';

    return `
      <div class="pantry-card ${statusCls}">
        <div class="pantry-card-head">
          <div class="pantry-card-info">
            <div class="pantry-card-name">${esc(ing.name)}</div>
            <div class="pantry-card-sub num">${unitMeta}${contMeta}</div>
          </div>
          <div class="pantry-controls">
            <div class="pantry-stepper">
              <button type="button" class="pantry-step-btn" data-pantry-frac="-1" data-ing-id="${ing.id}" title="Previous fraction step">−</button>
              <input class="pantry-srv-input num" type="number" step="any" inputmode="decimal" min="0" value="${srv.toFixed(2)}" data-pantry-set="${ing.id}" aria-label="Servings in stock" />
              <button type="button" class="pantry-step-btn" data-pantry-frac="1" data-ing-id="${ing.id}" title="Next fraction step">+</button>
            </div>
            <button type="button" class="pantry-zero-btn" data-pantry-zero="${ing.id}" title="Mark empty & add to Shopping List">0</button>
          </div>
        </div>
        ${quickRow}
        <div class="pantry-card-foot">
          <div class="pantry-thresh-wrap">
            <span>Low ≤</span>
            <input class="pantry-thresh-input num" type="number" step="any" inputmode="decimal" min="0" value="${fmtVal(thresh, 2)}" data-pantry-thresh="${ing.id}" aria-label="Low stock threshold in servings" />
            <span>srv</span>
          </div>
          <div class="pantry-foot-actions">
            ${onList
              ? `<span class="pantry-onlist-pill">On List ✓</span>`
              : `<button type="button" class="pantry-mini-btn" data-pantry-tolist="${ing.id}">+ List</button>`}
          </div>
        </div>
      </div>
    `;
  }).join('');

  // Fractional ladder steppers (.25, .33, .50, .67, .75, 1.00...)
  listEl.querySelectorAll('[data-pantry-frac]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ing = getIngredient(btn.dataset.ingId);
      if (!ing) return;
      const dir = Number(btn.dataset.pantryFrac) || 0;
      const prev = Number(ing.pantryServings) || 0;
      const next = stepPantryFraction(prev, dir);
      ing.pantryServings = next;
      if (dir < 0) syncLowStockToShoppingList(ing.id);
      saveState();
      renderPantryTab();
    });
  });

  // Quick +/- half & full container buttons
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
}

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
      const subText = `${fmtVal(totalSrv, 2)} srv total${item.autoAdded ? ' · low stock' : ''}`;
      return `
        <div class="shop-row">
          <button type="button" class="shop-check-btn" data-shop-check="${item.id}" aria-label="Check off ${esc(ing.name)}" title="Check off & restock pantry"></button>
          <div class="shop-row-main">
            <div class="shop-row-name">${esc(ing.name)}</div>
            <div class="shop-row-sub num">${subText}</div>
          </div>
          <div class="shop-row-right">
            <div class="shop-qty-wrap">
              <button type="button" class="log-qty-btn" data-shop-qty="-0.25" data-shop-id="${item.id}" title="Decrease 0.25 container">−</button>
              <input class="shop-qty-input num" type="number" step="any" inputmode="decimal" min="0.25" value="${fmtVal(qty, 2)}" data-shop-qty-set="${item.id}" aria-label="Containers" />
              <button type="button" class="log-qty-btn" data-shop-qty="0.25" data-shop-id="${item.id}" title="Increase 0.25 container">+</button>
            </div>
            <button type="button" class="shop-plus1-btn num" data-shop-qty="1" data-shop-id="${item.id}" title="Add 1 full container">+1</button>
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
              <button type="button" class="log-qty-btn" data-shop-qty="-0.25" data-shop-id="${item.id}" title="Decrease 0.25">−</button>
              <input class="shop-qty-input num" type="number" step="any" inputmode="decimal" min="0.25" value="${fmtVal(qty, 2)}" data-shop-qty-set="${item.id}" aria-label="Quantity" />
              <button type="button" class="log-qty-btn" data-shop-qty="0.25" data-shop-id="${item.id}" title="Increase 0.25">+</button>
            </div>
            <button type="button" class="shop-plus1-btn num" data-shop-qty="1" data-shop-id="${item.id}" title="Add 1">+1</button>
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

  // Container qty stepper (-0.25 / +0.25 / +1)
  listEl.querySelectorAll('[data-shop-qty]').forEach(btn => {
    btn.addEventListener('click', () => {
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
