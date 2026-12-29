import {
  store, getLogicalTodayKey, shiftDateKey, fmtDateLabel, fmtVal, confirmBackdrop, closeConfirm, toast, applyTheme
} from './store.js';
import {
  calcDayNutrients, updateDailyTabFlair
} from './nutrition.js';
import {
  syncGarminData
} from './sync.js';
import { syncProfileInputs, renderProfileDerived } from './profile.js';
import {
  renderFoodsTab, logDetailBackdrop, closeLogDetail
} from './foods.js';
import {
  ingBackdrop, closeIngModal, builderBackdrop, closeBuilder, quickLogBackdrop, closeQuickLogModal
} from './modals.js';
import {
  renderXpTab, culpritBackdrop, closeCulpritModal,
  targetsBackdrop, closeTargetsModal
} from './daily.js';
import { renderTrendsTab } from './trends.js';
import { syncSettingsInputs, renderSettingsStatus } from './settings.js';
import { renderPantryTab, updatePantryTabBadge, shopPhotoBackdrop, closeShopPhoto } from './pantry.js';
import { initPhotoStore } from './photos.js';

function render(syncInputs = false) {
  if (syncInputs) applyTheme();
  const today = getLogicalTodayKey();
  document.getElementById('dateLabelBtn').textContent = fmtDateLabel(store.currentDate);
  document.getElementById('nextDayBtn').disabled = store.currentDate >= today;

  const totals = calcDayNutrients(store.currentDate);
  document.getElementById('topCalPill').textContent = `${fmtVal(totals.calories, 0)} kcal`;
  const topSyncBtn = document.getElementById('topGarminSyncBtn');
  if (topSyncBtn) topSyncBtn.classList.toggle('hidden', !(store.state?.settings?.garminWorkerUrl));
  updatePantryTabBadge();

  if (store.activeTab === 'profile') {
    if (syncInputs) syncProfileInputs();
    renderProfileDerived(totals);
  } else if (store.activeTab === 'settings') {
    if (syncInputs) syncSettingsInputs();
    renderSettingsStatus();
  } else if (store.activeTab === 'foods') {
    renderFoodsTab();
  } else if (store.activeTab === 'pantry') {
    renderPantryTab();
  } else if (store.activeTab === 'xp') {
    renderXpTab(totals);
  } else if (store.activeTab === 'trends') {
    renderTrendsTab();
  }
}

store.render = render;

// 6-Tab switching + < > side arrows + horizontal swipe
const TAB_ORDER = ['profile', 'xp', 'foods', 'pantry', 'trends', 'settings'];

function updateTabArrows() {
  const idx = TAB_ORDER.indexOf(store.activeTab);
  const prevBtn = document.getElementById('tabNavPrevBtn');
  const nextBtn = document.getElementById('tabNavNextBtn');
  if (prevBtn) prevBtn.disabled = idx <= 0;
  if (nextBtn) nextBtn.disabled = idx < 0 || idx >= TAB_ORDER.length - 1;
}

function switchTab(tabName, dir = 0) {
  if (!TAB_ORDER.includes(tabName) || tabName === store.activeTab) return;
  const oldIdx = TAB_ORDER.indexOf(store.activeTab);
  const newIdx = TAB_ORDER.indexOf(tabName);
  const slideDir = dir !== 0 ? dir : (newIdx > oldIdx ? 1 : -1);

  store.activeTab = tabName;
  let activeBtn = null;
  document.querySelectorAll('.tab-btn').forEach(b => {
    const on = b.dataset.tab === store.activeTab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
    if (on) activeBtn = b;
  });

  document.querySelectorAll('.tab-panel').forEach(p => {
    const isTarget = p.id === `tab-${store.activeTab}`;
    p.style.transition = '';
    p.style.transform = '';
    p.style.opacity = '';
    p.classList.remove('slide-from-right', 'slide-from-left');
    p.classList.toggle('active', isTarget);
    if (isTarget) {
      void p.offsetWidth;
      p.classList.add(slideDir > 0 ? 'slide-from-right' : 'slide-from-left');
    }
  });

  if (activeBtn && activeBtn.scrollIntoView) {
    activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
  updateTabArrows();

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
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

const tabPrevBtn = document.getElementById('tabNavPrevBtn');
const tabNextBtn = document.getElementById('tabNavNextBtn');
if (tabPrevBtn) {
  tabPrevBtn.addEventListener('click', () => {
    const i = TAB_ORDER.indexOf(store.activeTab);
    if (i > 0) switchTab(TAB_ORDER[i - 1], -1);
  });
}
if (tabNextBtn) {
  tabNextBtn.addEventListener('click', () => {
    const i = TAB_ORDER.indexOf(store.activeTab);
    if (i >= 0 && i < TAB_ORDER.length - 1) switchTab(TAB_ORDER[i + 1], 1);
  });
}

// Smooth live-drag horizontal swipe between screens
let swipeStartX = 0, swipeStartY = 0, swipeEligible = false, swipeLocked = false, swipePanel = null;
const appRoot = document.querySelector('.app');
if (appRoot) {
  appRoot.addEventListener('touchstart', ev => {
    if (ev.touches.length !== 1) { swipeEligible = false; return; }
    const tgt = ev.target;
    if (
      document.querySelector('.modal-backdrop.open') ||
      tgt.closest('.tabs, .subtab-scroll, .chart-shell, .hm-grid-wrap, input, textarea, select, button')
    ) {
      swipeEligible = false;
      return;
    }
    swipeStartX = ev.touches[0].clientX;
    swipeStartY = ev.touches[0].clientY;
    swipeEligible = true;
    swipeLocked = false;
    swipePanel = document.querySelector('.tab-panel.active');
  }, { passive: true });

  appRoot.addEventListener('touchmove', ev => {
    if (!swipeEligible || !swipePanel || !ev.touches.length) return;
    const dx = ev.touches[0].clientX - swipeStartX;
    const dy = ev.touches[0].clientY - swipeStartY;
    if (!swipeLocked) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        swipeEligible = false;
        return;
      }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        swipeLocked = true;
        swipePanel.classList.remove('slide-from-right', 'slide-from-left');
        swipePanel.style.transition = 'none';
      } else {
        return;
      }
    }
    const i = TAB_ORDER.indexOf(store.activeTab);
    const atEdge = (dx > 0 && i === 0) || (dx < 0 && i === TAB_ORDER.length - 1);
    const damped = atEdge ? dx * 0.16 : Math.max(-140, Math.min(140, dx * 0.55));
    const fade = atEdge ? 1 : Math.max(0.55, 1 - Math.abs(damped) / 260);
    swipePanel.style.transform = `translateX(${damped.toFixed(1)}px)`;
    swipePanel.style.opacity = fade.toFixed(2);
  }, { passive: true });

  const finishSwipe = (ev) => {
    if (!swipeEligible) return;
    const wasLocked = swipeLocked;
    const panel = swipePanel;
    swipeEligible = false;
    swipeLocked = false;
    swipePanel = null;
    if (!wasLocked || !panel || !ev.changedTouches || !ev.changedTouches.length) return;

    const dx = ev.changedTouches[0].clientX - swipeStartX;
    const i = TAB_ORDER.indexOf(store.activeTab);
    if (dx <= -60 && i >= 0 && i < TAB_ORDER.length - 1) {
      switchTab(TAB_ORDER[i + 1], 1);
    } else if (dx >= 60 && i > 0) {
      switchTab(TAB_ORDER[i - 1], -1);
    } else {
      panel.style.transition = 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease';
      panel.style.transform = 'translateX(0)';
      panel.style.opacity = '1';
      setTimeout(() => {
        if (panel) { panel.style.transition = ''; panel.style.transform = ''; panel.style.opacity = ''; }
      }, 210);
    }
  };
  appRoot.addEventListener('touchend', finishSwipe, { passive: true });
  appRoot.addEventListener('touchcancel', finishSwipe, { passive: true });
}
updateTabArrows();


// Date nav
document.getElementById('prevDayBtn').addEventListener('click', () => {
  store.currentDate = shiftDateKey(store.currentDate, -1);
  updateDailyTabFlair();
  render(false);
});
document.getElementById('nextDayBtn').addEventListener('click', () => {
  if (store.currentDate < getLogicalTodayKey()) {
    store.currentDate = shiftDateKey(store.currentDate, 1);
    updateDailyTabFlair();
    render(false);
  }
});
document.getElementById('dateLabelBtn').addEventListener('click', () => {
  store.currentDate = getLogicalTodayKey();
  updateDailyTabFlair();
  render(false);
});

// Responsive chart resizing
let resizeRaf = null;
function handleChartResize() {
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    if (store.activeTab === 'trends') renderTrendsTab();
  });
}
if (typeof ResizeObserver !== 'undefined') {
  const chartRO = new ResizeObserver(handleChartResize);
  ['chartShell', 'weightChartShell', 'timingWindowShell', 'timingCurveShell', 'spendChartShell', 'chartLabShell'].forEach(id => {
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
  else if (shopPhotoBackdrop && shopPhotoBackdrop.classList.contains('open')) closeShopPhoto();
  else if (logDetailBackdrop && logDetailBackdrop.classList.contains('open')) closeLogDetail();
  else if (culpritBackdrop.classList.contains('open')) closeCulpritModal();
  else if (quickLogBackdrop.classList.contains('open')) closeQuickLogModal();
  else if (ingBackdrop.classList.contains('open')) closeIngModal();
  else if (builderBackdrop.classList.contains('open')) closeBuilder();
  else if (targetsBackdrop.classList.contains('open')) closeTargetsModal();
});



// Clicking NutriXP logo snaps back to Profile
const brandHomeBtn = document.getElementById('brandHomeBtn');
if (brandHomeBtn) {
  const goHome = () => {
    switchTab('profile');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  brandHomeBtn.addEventListener('click', goHome);
  brandHomeBtn.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); goHome(); }
  });
}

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

// Apply saved theme, initial render, and hydrate IndexedDB ingredient photos
applyTheme();
render(true);
initPhotoStore().then(count => {
  if (count > 0) render(false);
});
