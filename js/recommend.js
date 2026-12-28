import {
  MEAL_TYPES, NUTRIENTS, SCORED_NUTRIENTS
} from './constants.js';
import {
  fmtMoney, fmtVal, getTimeOfDayMealTypes, store
} from './store.js';
import {
  calcDayNutrients, calcFoodCost, calcFoodNutrients, evaluateStatus, getEffectiveTarget, getFoodPantryStatus, hasDayLogs
} from './nutrition.js';

export function getFoodQualityBadges(n) {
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

export const REC_MODES = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'goals',    label: 'Hit Goals' },
  { id: 'light',    label: 'Light / Low-Dmg' },
  { id: 'protein',  label: 'High Protein' },
  { id: 'pantry',   label: 'Pantry Ready' }
];

export function shortNutrLabel(nu) {
  return nu.label
    .replace('Dietary ', '')
    .replace('Total ', '')
    .replace('Saturated ', 'Sat ')
    .replace('Added ', 'Add ');
}

export function getRecommendedFoods(entries, activeFilters = [], recMode = 'balanced') {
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
    const isOverMax = t.max > 0 && cur > t.max;
    if (isOverMax) {
      overLimits.push(shortNutrLabel(nu));
      continue;
    }
    if (nu.isLimit) continue;
    // Only treat as needed when genuinely below target (never when in warn/over-max range)
    if (!st.goalMet && t.target > 0 && cur < t.target) {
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
    let flipsToOver = 0;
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
        if (cur <= t.max) flipsToOver++;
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
      flipsToOver,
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
