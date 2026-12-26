import {
  store, toDateKey, shiftDateKey, fmtDateLabel, fmtVal,
  calcDayNutrients, updateDailyTabFlair, confirmBackdrop, closeConfirm, syncGarminData, toast
} from './store.js';
import { syncProfileInputs, renderProfileDerived } from './profile.js';
import {
  renderFoodsTab, ingBackdrop, closeIngModal,
  builderBackdrop, closeBuilder, quickLogBackdrop, closeQuickLogModal
} from './foods.js';
import {
  renderXpTab, culpritBackdrop, closeCulpritModal,
  targetsBackdrop, closeTargetsModal
} from './daily.js';
import { renderTrendsTab } from './trends.js';
import { renderSpendingTab } from './spending.js';

function render(syncInputs = false) {
  const today = toDateKey(new Date());
  document.getElementById('dateLabelBtn').textContent = fmtDateLabel(store.currentDate);
  document.getElementById('nextDayBtn').disabled = store.currentDate >= today;

  const totals = calcDayNutrients(store.currentDate);
  document.getElementById('topCalPill').textContent = `${fmtVal(totals.calories, 0)} kcal`;
  const topSyncBtn = document.getElementById('topGarminSyncBtn');
  if (topSyncBtn) topSyncBtn.classList.toggle('hidden', !(store.state?.settings?.garminWorkerUrl));

  if (store.activeTab === 'profile') {
    if (syncInputs) syncProfileInputs();
    renderProfileDerived(totals);
  } else if (store.activeTab === 'foods') {
    renderFoodsTab();
  } else if (store.activeTab === 'xp') {
    renderXpTab(totals);
  } else if (store.activeTab === 'trends') {
    renderTrendsTab();
  } else if (store.activeTab === 'spending') {
    renderSpendingTab();
  }
}

store.render = render;

// Tab switching
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    store.activeTab = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(b => {
      const on = b.dataset.tab === store.activeTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${store.activeTab}`));
    if (
      store.activeTab === 'xp' &&
      store.pendingDailyFlair.date === store.currentDate &&
      (store.pendingDailyFlair.hit.size || store.pendingDailyFlair.over.size)
    ) {
      store.activeDailyReveal = {
        hit: new Set(store.pendingDailyFlair.hit),
        over: new Set(store.pendingDailyFlair.over)
      };
      store.pendingDailyFlair = { date: null, hit: new Set(), over: new Set() };
      updateDailyTabFlair();
      if (store.revealClearTimer) clearTimeout(store.revealClearTimer);
      store.revealClearTimer = setTimeout(() => {
        store.activeDailyReveal = { hit: new Set(), over: new Set() };
      }, 4200);
    }
    render(true);
  });
});

// Date nav
document.getElementById('prevDayBtn').addEventListener('click', () => {
  store.currentDate = shiftDateKey(store.currentDate, -1);
  updateDailyTabFlair();
  render(false);
});
document.getElementById('nextDayBtn').addEventListener('click', () => {
  if (store.currentDate < toDateKey(new Date())) {
    store.currentDate = shiftDateKey(store.currentDate, 1);
    updateDailyTabFlair();
    render(false);
  }
});
document.getElementById('dateLabelBtn').addEventListener('click', () => {
  store.currentDate = toDateKey(new Date());
  updateDailyTabFlair();
  render(false);
});

// Responsive chart resizing
let resizeRaf = null;
function handleChartResize() {
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    if (store.activeTab === 'trends') renderTrendsTab();
    else if (store.activeTab === 'spending') renderSpendingTab();
  });
}
if (typeof ResizeObserver !== 'undefined') {
  const chartRO = new ResizeObserver(handleChartResize);
  ['chartShell', 'weightChartShell', 'timingWindowShell', 'timingCurveShell', 'spendChartShell'].forEach(id => {
    const el = document.getElementById(id);
    if (el) chartRO.observe(el);
  });
} else {
  window.addEventListener('resize', handleChartResize);
}

// Layered Escape key handler (closes only topmost open modal)
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape') return;
  if (confirmBackdrop.classList.contains('open')) closeConfirm();
  else if (culpritBackdrop.classList.contains('open')) closeCulpritModal();
  else if (quickLogBackdrop.classList.contains('open')) closeQuickLogModal();
  else if (ingBackdrop.classList.contains('open')) closeIngModal();
  else if (builderBackdrop.classList.contains('open')) closeBuilder();
  else if (targetsBackdrop.classList.contains('open')) closeTargetsModal();
});


// Topbar 1-tap Garmin sync
const topGarminBtn = document.getElementById('topGarminSyncBtn');
if (topGarminBtn) {
  topGarminBtn.addEventListener('click', async () => {
    topGarminBtn.classList.add('syncing');
    topGarminBtn.textContent = '⏳ Syncing';
    try {
      const res = await syncGarminData();
      toast(`Synced ${res.merged} day${res.merged === 1 ? '' : 's'} from Garmin`);
    } catch (err) {
      toast(err.message || 'Garmin sync failed');
    } finally {
      topGarminBtn.classList.remove('syncing');
      topGarminBtn.textContent = '⌚ Sync';
    }
  });
}

// Initial render
render(true);
