import {
  CALORIE_SCALED_NUTRIENTS, NUTRIENTS, NUTRIENT_MAP, SCORED_NUTRIENTS
} from './constants.js';
import {
  emptyNutrients, ensureDay, getLateMealCutoffMins, getLogicalTodayKey, normalizeQty, parseDateKey, parseLogicalMins, shiftDateKey, store, uid
} from './store.js';
import {
  getDayGarmin, getGarminDayList
} from './sync.js';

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
export function isDayIncomplete(dateKey) {
  return !!store.state.days[dateKey]?.modules?.nutrition?.incomplete;
}
export function setDayIncomplete(dateKey, flag) {
  const day = ensureDay(dateKey);
  if (flag) day.modules.nutrition.incomplete = true;
  else delete day.modules.nutrition.incomplete;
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
    if (!hasDayLogs(dk) || isDayIncomplete(dk)) continue;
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
    const incomplete = isDayIncomplete(key);
    const foodsToday = [];
    if (entries.length > 0) {
      for (const e of entries) {
        const disp = getEntryDisplay(e);
        const qty = normalizeQty(e.qty) || 1;
        const fc = getEntryCost(e);
        const keyId = e.foodId || `snap_${disp.name}`;
        foodsToday.push(disp.name);
        if (!incomplete) {
          if (!foodMap[keyId]) foodMap[keyId] = { name: disp.name, icon: disp.icon, servings: 0, unitCost: fc, totalCost: 0 };
          foodMap[keyId].servings = normalizeQty(foodMap[keyId].servings + qty);
          foodMap[keyId].totalCost += fc * qty;
        }
      }
      if (!incomplete) {
        loggedDays++;
        totalCost += dayCost;
        totalCals += dayCals;
        totalProtein += dayPro;
      }
    }
    daily.push({ day: d, key, cost: dayCost, cals: dayCals, hasLog: entries.length > 0, incomplete, foods: [...new Set(foodsToday)] });
  }
  const avgPerDay = loggedDays > 0 ? totalCost / loggedDays : 0;
  const projected = avgPerDay * daysInMonth;
  const costPer1k = totalCals > 0 ? (totalCost / totalCals) * 1000 : 0;
  const costPer50gPro = totalProtein > 0 ? (totalCost / totalProtein) * 50 : 0;
  const drivers = Object.values(foodMap).sort((a, b) => b.totalCost - a.totalCost);
  return { daysInMonth, totalCost, totalCals, totalProtein, loggedDays, avgPerDay, projected, costPer1k, costPer50gPro, daily, drivers };
}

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
    if (hasDayLogs(dk) && !isDayIncomplete(dk)) {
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

// ==================== GARMIN BIOMETRICS ANALYTICS ====================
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
