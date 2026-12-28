import {
  store, saveState, getLogicalTodayKey, parseDateKey, fmtVal, fmtMoney, esc, renderIcon, syncSvgDimensions
} from './store.js';
import {
  calcFoodNutrients, calcFoodCost, getIngCostPerServing, calcMonthStats
} from './nutrition.js';

/* ==================== TAB 4: SPENDING ==================== */
function isAtCurrentMonth(y, m) {
  const n = parseDateKey(getLogicalTodayKey());
  return y > n.getFullYear() || (y === n.getFullYear() && m >= n.getMonth());
}

document.getElementById('prevMonthBtn').addEventListener('click', () => {
  store.spendMonth--; if (store.spendMonth < 0) { store.spendMonth = 11; store.spendYear--; }
  renderSpendingTab();
});
document.getElementById('nextMonthBtn').addEventListener('click', () => {
  if (isAtCurrentMonth(store.spendYear, store.spendMonth)) return;
  store.spendMonth++; if (store.spendMonth > 11) { store.spendMonth = 0; store.spendYear++; }
  renderSpendingTab();
});

export function renderSpendingTab() {
  const label = new Date(store.spendYear, store.spendMonth, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  document.getElementById('monthLabelText').textContent = label;
  document.getElementById('nextMonthBtn').disabled = isAtCurrentMonth(store.spendYear, store.spendMonth);
  const ms = calcMonthStats(store.spendYear, store.spendMonth);

  document.getElementById('spendKpis').innerHTML = `
    <div class="stat-tile"><div class="stat-label">Month-to-Date</div><div class="stat-val num" style="color:var(--emerald);">${fmtMoney(ms.totalCost)}</div></div>
    <div class="stat-tile"><div class="stat-label">Avg $ / Logged Day</div><div class="stat-val num" style="color:var(--sky);">${ms.loggedDays ? fmtMoney(ms.avgPerDay) : '—'}</div></div>
    <div class="stat-tile"><div class="stat-label">Projected Monthly</div><div class="stat-val num" style="color:var(--txt-amber);">${ms.loggedDays ? fmtMoney(ms.projected) : '—'}</div></div>
    <div class="stat-tile"><div class="stat-label">Cost / 1,000 kcal</div><div class="stat-val num">${ms.costPer1k > 0 ? fmtMoney(ms.costPer1k) : '—'}</div></div>
    <div class="stat-tile"><div class="stat-label">Cost / 50g Protein</div><div class="stat-val num" style="color:var(--txt-violet);">${ms.costPer50gPro > 0 ? fmtMoney(ms.costPer50gPro) : '—'}</div></div>
  `;

  const svg = document.getElementById('spendSvg');
  const shell = document.getElementById('spendChartShell');
  const { W, H } = syncSvgDimensions(svg, shell, 800, 260);
  const padL = 44, padR = 14, padT = 20, padB = 32;
  const innerW = Math.max(100, W - padL - padR);
  const innerH = Math.max(80, H - padT - padB);
  const maxCost = Math.max(10, ...ms.daily.map(d => d.cost));
  const yMax = Math.ceil(maxCost / 5) * 5;
  const slotW = innerW / ms.daysInMonth;
  const barW = Math.max(3, slotW * 0.68);
  const labelStep = Math.max(1, Math.ceil((ms.daysInMonth * 28) / innerW));

  let grid = '';
  for (let s = 0; s <= 4; s++) {
    const v = (yMax / 4) * s;
    const y = padT + innerH - (v / yMax) * innerH;
    grid += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--chart-grid)" stroke-width="1"/><text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="var(--chart-axis)" font-size="10.5">$${Math.round(v)}</text>`;
  }

  const bars = ms.daily.map((d, i) => {
    const x = padL + i * slotW + (slotW - barW) / 2;
    const h = d.cost > 0 ? Math.max(4, (d.cost / yMax) * innerH) : 2;
    const y = padT + innerH - h;
    const fill = d.cost > 0 ? '#10b981' : '#1e293b';
    const showLbl = d.day === 1 || d.day === ms.daysInMonth || (d.day % Math.max(5, labelStep) === 0 && (ms.daysInMonth - d.day) >= 2);
    return `
      <g class="s-bar" data-idx="${i}" style="cursor:pointer;">
        <rect x="${(padL + i * slotW).toFixed(1)}" y="${padT}" width="${slotW.toFixed(1)}" height="${innerH}" fill="transparent"/>
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${fill}" opacity="${d.cost > 0 ? '0.92' : '0.45'}"/>
        ${showLbl ? `<text x="${(x + barW / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="var(--chart-axis)" font-size="10">${d.day}</text>` : ''}
      </g>
    `;
  }).join('');
  svg.innerHTML = grid + bars;

  const tip = document.getElementById('spendTooltip');
  svg.querySelectorAll('.s-bar').forEach(g => {
    const show = () => {
      const idx = parseInt(g.dataset.idx, 10);
      const d = ms.daily[idx];
      const foodText = d.foods.length ? d.foods.slice(0, 3).join(', ') + (d.foods.length > 3 ? '…' : '') : 'No foods logged';
      tip.innerHTML = `<div style="font-weight:700;">${label.split(' ')[0]} ${d.day}</div><div class="num" style="color:var(--txt-emerald);font-weight:700;">${fmtMoney(d.cost)}</div><div style="font-size:10.5px;color:var(--text-muted);max-width:190px;white-space:normal;">${esc(foodText)}</div>`;
      const cx = padL + idx * slotW + slotW / 2;
      tip.style.left = `${Math.min(Math.max(8, cx - 72), Math.max(8, W - 190))}px`;
      tip.style.top = '12px';
      tip.classList.add('visible');
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('click', show);
    g.addEventListener('mouseleave', () => tip.classList.remove('visible'));
  });

  const valMetric = store.state.ui.spendValMetric || 'protein';
  const valSrc = store.state.ui.spendValSrc || 'foods';
  document.querySelectorAll('[data-val-metric]').forEach(b => b.classList.toggle('active', b.dataset.valMetric === valMetric));
  document.querySelectorAll('[data-val-src]').forEach(b => b.classList.toggle('active', b.dataset.valSrc === valSrc));

  const rawItems = valSrc === 'foods'
    ? store.state.foods.map(f => {
        const n = calcFoodNutrients(f);
        const cost = calcFoodCost(f);
        return { name: f.name, icon: f.icon || '🍽️', cost, cal: n.calories || 0, pro: n.protein || 0 };
      })
    : store.state.ingredients.map(ing => ({
        name: ing.name, icon: '🧂', cost: getIngCostPerServing(ing), cal: Number(ing.nutrients?.calories) || 0, pro: Number(ing.nutrients?.protein) || 0
      }));

  const scoredItems = rawItems
    .filter(it => it.cost > 0 && (valMetric === 'protein' ? it.pro > 0 : it.cal > 0))
    .map(it => ({
      ...it,
      perPro50: it.pro > 0 ? (it.cost / it.pro) * 50 : null,
      perKcal1k: it.cal > 0 ? (it.cost / it.cal) * 1000 : null,
      primary: valMetric === 'protein' ? (it.cost / it.pro) * 50 : (it.cost / it.cal) * 1000
    }))
    .sort((a, b) => a.primary - b.primary);

  const valListEl = document.getElementById('valueEffList');
  if (scoredItems.length === 0) {
    valListEl.innerHTML = `<div style="padding:12px;text-align:center;font-size:12px;color:var(--text-dim);">Add container price &amp; servings to your ${valSrc} to compare ${valMetric === 'protein' ? '$/50g protein' : '$/1,000 kcal'}.</div>`;
  } else {
    const maxVal = Math.max(...scoredItems.map(x => x.primary), 0.01);
    valListEl.innerHTML = scoredItems.slice(0, 12).map((it, idx) => {
      const pct = Math.max(8, Math.round((it.primary / maxVal) * 100));
      const ratio = idx / Math.max(1, scoredItems.length - 1);
      const color = ratio <= 0.35 ? '#10b981' : (ratio <= 0.72 ? '#38bdf8' : '#f59e0b');
      const secText = valMetric === 'protein'
        ? (it.perKcal1k ? `${fmtMoney(it.perKcal1k)}/1k kcal` : '')
        : (it.perPro50 ? `${fmtMoney(it.perPro50)}/50g P` : '');
      return `
        <div class="val-bar-row">
          <div class="val-bar-top">
            <span style="font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${renderIcon(it.icon, 16)} ${esc(it.name)}</span>
            <span class="num" style="flex-shrink:0;">
              <strong style="color:${color};">${fmtMoney(it.primary)}</strong>
              <span style="color:var(--text-dim);font-size:11px;"> / ${valMetric === 'protein' ? '50g P' : '1k kcal'}${secText ? ' · ' + secText : ''}</span>
            </span>
          </div>
          <div class="val-bar-track"><div class="val-bar-fill" style="width:${pct}%;background:${color};"></div></div>
        </div>
      `;
    }).join('');
  }

  const shareBar = document.getElementById('spendShareBar');
  const drvEl = document.getElementById('topCostDrivers');
  if (ms.drivers.length === 0 || ms.totalCost <= 0) {
    shareBar.classList.add('hidden');
    drvEl.innerHTML = `<div style="padding:14px;text-align:center;font-size:12.5px;color:var(--text-dim);">No priced foods logged this month yet. Add container cost &amp; servings on your ingredients to see cost breakdowns.</div>`;
  } else {
    const palette = ['#10b981', '#38bdf8', '#a78bfa', '#f59e0b', '#fb7185', '#2dd4bf'];
    const barDrivers = ms.drivers.filter(d => d.totalCost > 0).slice(0, 6);
    const colorMap = new Map(barDrivers.map((dr, idx) => [dr, palette[idx % palette.length]]));
    shareBar.classList.remove('hidden');
    shareBar.innerHTML = barDrivers.map((dr, idx) => {
      const pct = (dr.totalCost / ms.totalCost) * 100;
      return `<div class="spend-share-seg" style="width:${pct.toFixed(1)}%;background:${palette[idx % palette.length]};" title="${esc(dr.name)}: ${fmtMoney(dr.totalCost)} (${Math.round(pct)}%)"></div>`;
    }).join('');

    drvEl.innerHTML = ms.drivers.map(dr => {
      const sharePct = ms.totalCost > 0 ? Math.round((dr.totalCost / ms.totalCost) * 100) : 0;
      const edgeColor = colorMap.get(dr) || 'transparent';
      return `
      <div class="spend-row" style="--drv-color:${edgeColor};">
        <div style="display:flex;align-items:center;gap:9px;">
          <span style="font-size:18px;display:inline-flex;align-items:center;">${renderIcon(dr.icon, 18)}</span>
          <div>
            <div style="font-weight:650;">${esc(dr.name)}</div>
            <div class="num" style="font-size:11px;color:var(--text-dim);">${fmtVal(dr.servings, 2)} serving${dr.servings === 1 ? '' : 's'} × ${fmtMoney(dr.unitCost)} · ${sharePct}%</div>
          </div>
        </div>
        <div class="num" style="font-weight:800;color:var(--txt-amber);">${fmtMoney(dr.totalCost)}</div>
      </div>
    `;
    }).join('');
  }
}

document.querySelectorAll('[data-val-metric]').forEach(btn => {
  btn.addEventListener('click', () => {
    store.state.ui.spendValMetric = btn.dataset.valMetric;
    saveState();
    renderSpendingTab();
  });
});
document.querySelectorAll('[data-val-src]').forEach(btn => {
  btn.addEventListener('click', () => {
    store.state.ui.spendValSrc = btn.dataset.valSrc;
    saveState();
    renderSpendingTab();
  });
});
