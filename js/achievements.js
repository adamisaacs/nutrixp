import { NUTRIENTS, NUTRIENT_MAP, SCORED_NUTRIENTS } from './constants.js';
import {
  store, getLogicalTodayKey, parseDateKey, shiftDateKey,
  hasDayLogs, getDayEntries, calcDayNutrients, calcDayCost,
  calcFoodNutrients, getEffectiveTarget, isGoalMet, countBioGoalsMet,
  calcStreak, calcAdaptiveTdee, calcNavyBodyComp, getDayGarmin, calcGarminStats,
  evaluateStatus, esc
} from './store.js';

const EVERGREEN_TIERS = [1, 3, 7, 14, 30, 60, 100, 180, 365];

function resolveEvergreenTier(value, customTiers) {
  const tiers = customTiers || EVERGREEN_TIERS;
  let level = 0;
  let nextGoal = tiers[0];
  for (let i = 0; i < tiers.length; i++) {
    if (value >= tiers[i]) {
      level = i + 1;
    } else {
      nextGoal = tiers[i];
      break;
    }
  }
  if (level >= tiers.length) {
    const last = tiers[tiers.length - 1];
    const step = last >= 100 ? 100 : (last >= 20 ? 10 : 5);
    const extra = Math.floor((value - last) / step);
    level = tiers.length + extra;
    nextGoal = last + (extra + 1) * step;
  }
  return { level, nextGoal };
}

let achFilter = 'all';

function bindAchFilter() {
  const bar = document.getElementById('achFilterBar');
  if (!bar || bar.dataset.bound) return;
  bar.dataset.bound = '1';
  bar.querySelectorAll('[data-ach-cat]').forEach(btn => {
    btn.addEventListener('click', () => {
      achFilter = btn.dataset.achCat;
      bar.querySelectorAll('[data-ach-cat]').forEach(b => b.classList.toggle('active', b.dataset.achCat === achFilter));
      renderAchievementsTab();
    });
  });
}

function buildMetrics() {
  const todayKey = getLogicalTodayKey();
  const allDayKeys = Object.keys(store.state.days || {}).sort();
  const loggedKeys = allDayKeys.filter(dk => hasDayLogs(dk));
  const loggedDays = loggedKeys.length;
  const streak = calcStreak();
  const calTarget = Number(store.state.targets?.calories?.target) || 2000;

  let totalEntries = 0;
  let totalQuickLogs = 0;
  let bio10Days = 0, bioPerfectDays = 0, macroTrifectaDays = 0;
  let earlyBirdDays = 0, nightOwlDays = 0, midnightGremlinDays = 0;
  let omadDays = 0, feastDays = 0, saltLickDays = 0, sweetToothDays = 0;
  let redAlertDays = 0, zeroFiberDays = 0, weekendLoggedDays = 0;
  let knaGoodDays = 0, knaOptimalDays = 0, harvardPassDays = 0;
  let budget10Days = 0, budget15Days = 0, pennyPincherDays = 0;
  let highRollerDays = 0, treatYourselfDays = 0;
  let pricedDays = 0;

  const nutrientHitDays = {};
  for (const nu of NUTRIENTS) nutrientHitDays[nu.key] = 0;

  // Monthly spend buckets
  const monthSpend = {};
  const monthDays = {};

  for (const dk of loggedKeys) {
    const entries = getDayEntries(dk);
    totalEntries += entries.length;
    const totals = calcDayNutrients(dk);
    const cost = calcDayCost(dk);
    const bio = countBioGoalsMet(totals, true);
    const dObj = parseDateKey(dk);
    const dow = dObj.getDay();
    if (dow === 0 || dow === 6) weekendLoggedDays++;

    const ym = dk.slice(0, 7);
    monthSpend[ym] = (monthSpend[ym] || 0) + cost;
    monthDays[ym] = (monthDays[ym] || 0) + 1;

    if (bio >= 10) bio10Days++;
    if (bio >= SCORED_NUTRIENTS.length) bioPerfectDays++;

    const macroKeys = ['calories', 'protein', 'totalCarbs', 'totalFat'];
    if (macroKeys.every(k => isGoalMet(NUTRIENT_MAP[k], totals[k] || 0, getEffectiveTarget(k), true))) {
      macroTrifectaDays++;
    }

    let redCount = 0;
    for (const nu of NUTRIENTS) {
      const t = getEffectiveTarget(nu.key);
      const val = totals[nu.key] || 0;
      if (isGoalMet(nu, val, t, true)) nutrientHitDays[nu.key]++;
      const st = evaluateStatus(val, t, !!nu.isLimit, true);
      if (st.over) redCount++;
    }
    if (redCount >= 3) redAlertDays++;

    // Bad / quirky food achievements
    if ((totals.calories || 0) >= calTarget + 800) feastDays++;
    const sodMax = getEffectiveTarget('sodium')?.max || 2300;
    if ((totals.sodium || 0) >= sodMax * 1.5) saltLickDays++;
    const addSugMax = getEffectiveTarget('addedSugars')?.max || 50;
    if ((totals.addedSugars || 0) > addSugMax) sweetToothDays++;
    if ((totals.calories || 0) >= 1500 && (totals.fiber || 0) < 5) zeroFiberDays++;

    // Science ratios
    if ((totals.sodium || 0) > 0 && (totals.potassium || 0) > 0) {
      const kna = totals.potassium / totals.sodium;
      if (kna >= 1.0) knaGoodDays++;
      if (kna >= 1.5) knaOptimalDays++;
    }
    if ((totals.totalCarbs || 0) >= 20 && (totals.fiber || 0) > 0) {
      if ((totals.totalCarbs / totals.fiber) <= 10) harvardPassDays++;
    }

    // Spending achievements (require a real day >= 1200 kcal for frugal badges so partial days don't cheat)
    if (cost > 0) {
      pricedDays++;
      if ((totals.calories || 0) >= 1200 && cost < 10) budget10Days++;
      if ((totals.calories || 0) >= 1200 && cost < 15) budget15Days++;
      if ((totals.calories || 0) >= 1200 && (cost / totals.calories) * 1000 < 4) pennyPincherDays++;
      if (cost >= 35) highRollerDays++;
      if (cost >= 50) treatYourselfDays++;
    }

    // Timing & single-entry checks
    let minMin = Infinity, maxMin = -1, hitOmad = false;
    for (const e of entries) {
      if (e.quickLog) totalQuickLogs++;
      const cals = (e.snapshot?.nutrients?.calories || 0) * (Number(e.qty) || 1);
      if (cals >= 1200) hitOmad = true;
      if (e.time && e.time.includes(':')) {
        const [hh, mm] = e.time.split(':').map(Number);
        if (Number.isFinite(hh) && Number.isFinite(mm)) {
          const m = hh * 60 + mm;
          if (m < minMin) minMin = m;
          if (m > maxMin) maxMin = m;
        }
      }
    }
    if (hitOmad) omadDays++;
    if (minMin < 8 * 60) earlyBirdDays++;
    if (maxMin >= 22 * 60) nightOwlDays++;
    if (maxMin >= 23 * 60 + 30) midnightGremlinDays++;
  }

  // Accidental fast days: past days strictly between first & last logged food day with 0 food logs
  let fastDays = 0;
  if (loggedKeys.length >= 2) {
    const firstLog = loggedKeys[0];
    const lastLog = loggedKeys[loggedKeys.length - 1];
    let cur = shiftDateKey(firstLog, 1);
    let guard = 0;
    while (cur < lastLog && cur < todayKey && guard < 400) {
      if (!hasDayLogs(cur)) fastDays++;
      cur = shiftDateKey(cur, 1);
      guard++;
    }
  }

  // Monthly spend milestones
  let bigSpendMonths = 0, leanMonths = 0;
  for (const ym of Object.keys(monthSpend)) {
    if (monthSpend[ym] >= 400) bigSpendMonths++;
    if (monthDays[ym] >= 15 && monthSpend[ym] > 0 && monthSpend[ym] < 250) leanMonths++;
  }

  // Foods & ingredients
  const foods = store.state.foods || [];
  const ingredients = store.state.ingredients || [];
  const multiIngFoods = foods.filter(f => (f.items || []).length >= 3).length;
  const harvardFoods = foods.filter(f => {
    const fn = calcFoodNutrients(f);
    return (fn.totalCarbs || 0) >= 10 && (fn.fiber || 0) > 0 && (fn.totalCarbs / fn.fiber) <= 10;
  }).length;
  const highValProFoods = foods.filter(f => {
    const fn = calcFoodNutrients(f);
    const c = (f.items || []).reduce((acc, it) => {
      const ing = ingredients.find(x => x.id === it.ingId);
      if (!ing || !ing.servingsPerContainer || !ing.containerCost) return acc;
      const ups = (ing.unitsPerServing && Number(ing.unitsPerServing[it.unit])) || Number(ing.baseAmt) || 1;
      return acc + ((Number(it.amount) || 0) / ups) * (Number(ing.containerCost) / Number(ing.servingsPerContainer));
    }, 0);
    return c > 0 && (fn.protein || 0) >= 20 && (fn.protein / c) >= 20; // >= 20g protein per $1
  }).length;

  // Body & Analysis
  const wtLogs = (store.state.weightLogs || []).filter(w => Number.isFinite(w.weight) && w.weight > 0);
  const tapeLogs = (store.state.weightLogs || []).filter(w => (Number.isFinite(w.waist) && w.waist > 0) || (Number.isFinite(w.neck) && w.neck > 0));
  const navy = calcNavyBodyComp();
  const ad = calcAdaptiveTdee();

  // Garmin Watch metrics across all synced days
  const garminKeys = allDayKeys.filter(dk => !!getDayGarmin(dk));
  let step8kDays = 0, step10kDays = 0, step15kDays = 0, couchDays = 0;
  let active600Days = 0, active1000Days = 0, vig30Days = 0;
  let balancedHrvDays = 0, lowHrvDays = 0, lowRhrDays = 0, earlyCutoffZenDays = 0;

  for (const dk of garminKeys) {
    const g = getDayGarmin(dk);
    if (!g) continue;
    const isPast = dk < todayKey;
    if (Number.isFinite(g.steps)) {
      if (g.steps >= 8000) step8kDays++;
      if (g.steps >= 10000) step10kDays++;
      if (g.steps >= 15000) step15kDays++;
      if (isPast && g.steps > 0 && g.steps < 2000) couchDays++;
    }
    if (Number.isFinite(g.activeCals)) {
      if (g.activeCals >= 600) active600Days++;
      if (g.activeCals >= 1000) active1000Days++;
    }
    if (Number.isFinite(g.vigMins) && g.vigMins >= 30) vig30Days++;
    if (Number.isFinite(g.rhr) && g.rhr > 0 && g.rhr <= 55) lowRhrDays++;
    if (Number.isFinite(g.hrvAvg) && g.hrvAvg > 0) {
      const isBal = (g.hrvBalLow && g.hrvAvg >= g.hrvBalLow) || g.hrvStatus === 'BALANCED';
      const isLow = (g.hrvBalLow && g.hrvAvg < g.hrvBalLow) || g.hrvStatus === 'LOW';
      if (isBal) balancedHrvDays++;
      if (isLow) lowHrvDays++;

      // Early cutoff + balanced HRV
      if (isBal) {
        const prevEntries = getDayEntries(shiftDateKey(dk, -1));
        if (prevEntries.length) {
          let lastM = -1;
          for (const e of prevEntries) {
            if (e.time && e.time.includes(':')) {
              const [hh, mm] = e.time.split(':').map(Number);
              if (Number.isFinite(hh) && Number.isFinite(mm)) lastM = Math.max(lastM, hh * 60 + mm);
            }
          }
          if (lastM >= 0 && lastM < 20 * 60 + 30) earlyCutoffZenDays++;
        }
      }
    }
  }
  const gs = calcGarminStats();

  return {
    loggedDays, streak, totalEntries, totalQuickLogs, weekendLoggedDays,
    bio10Days, bioPerfectDays, macroTrifectaDays,
    earlyBirdDays, nightOwlDays, midnightGremlinDays,
    omadDays, feastDays, saltLickDays, sweetToothDays, redAlertDays, zeroFiberDays, fastDays,
    knaGoodDays, knaOptimalDays, harvardPassDays,
    budget10Days, budget15Days, pennyPincherDays, highRollerDays, treatYourselfDays, pricedDays,
    bigSpendMonths, leanMonths,
    foodCount: foods.length, ingCount: ingredients.length, multiIngFoods, harvardFoods, highValProFoods,
    wtLogCount: wtLogs.length, tapeLogCount: tapeLogs.length,
    navyReady: navy.ready ? 1 : 0, whtrHealthy: (navy.whtr && navy.whtr < 0.5) ? 1 : 0,
    adaptiveReady: ad.ready ? 1 : 0,
    garminSyncedDays: garminKeys.length,
    step8kDays, step10kDays, step15kDays, couchDays,
    active600Days, active1000Days, vig30Days,
    balancedHrvDays, lowHrvDays, lowRhrDays, earlyCutoffZenDays,
    wkIntensityHit: gs.wkEqMins >= 150 ? 1 : 0,
    nutrientHitDays
  };
}

const ACHIEVEMENT_DEFS = [
  // ---- LOGGING & CONSISTENCY (12) ----
  { id:'log_days', cat:'logging', icon:'📅', name:'Daily Tracker', desc:'Log at least 1 meal on separate days', unit:'d', get:m => m.loggedDays },
  { id:'streak', cat:'logging', icon:'🔥', name:'Calorie Streak', desc:'Consecutive days hitting calorie target', unit:'d', get:m => m.streak },
  { id:'entries', cat:'logging', icon:'🍽️', name:'Plate Counter', desc:'Total food entries logged', unit:'x', tiers:[5, 25, 75, 150, 300, 600, 1000], get:m => m.totalEntries },
  { id:'ing_lib', cat:'logging', icon:'🧂', name:'Pantry Architect', desc:'Saved ingredients in your library', unit:'', tiers:[5, 15, 30, 60, 100], get:m => m.ingCount },
  { id:'food_lib', cat:'logging', icon:'🥗', name:'Meal Prepper', desc:'Saved reusable foods built', unit:'', tiers:[3, 10, 20, 40, 75], get:m => m.foodCount },
  { id:'chef', cat:'logging', icon:'👨‍🍳', name:'Home Chef', desc:'Saved foods with 3+ ingredients', unit:'', tiers:[1, 5, 12, 25], get:m => m.multiIngFoods },
  { id:'quick_log', cat:'logging', icon:'⚡', name:'Quick Draw', desc:'One-off Quick Log meals recorded', unit:'x', tiers:[1, 5, 15, 30, 60], get:m => m.totalQuickLogs },
  { id:'early_bird', cat:'logging', icon:'🌅', name:'Early Bird', desc:'Days with first meal before 8:00 AM', unit:'d', get:m => m.earlyBirdDays },
  { id:'night_owl', cat:'logging', icon:'🦉', name:'Night Owl', desc:'Days with a meal logged after 10:00 PM', unit:'d', get:m => m.nightOwlDays },
  { id:'weekend', cat:'logging', icon:'🎉', name:'Weekend Warrior', desc:'Saturdays & Sundays with food logged', unit:'d', tiers:[2, 6, 14, 30, 60], get:m => m.weekendLoggedDays },
  { id:'wt_logs', cat:'logging', icon:'⚖️', name:'Scale Discipline', desc:'Body weight entries logged', unit:'x', tiers:[2, 7, 15, 30, 60, 100], get:m => m.wtLogCount },
  { id:'tape_logs', cat:'logging', icon:'📏', name:'Tape Measure Pro', desc:'Waist or neck measurements logged', unit:'x', tiers:[1, 4, 10, 20, 40], get:m => m.tapeLogCount },

  // ---- NUTRITION & MICROS (11) ----
  { id:'bio10', cat:'nutrition', icon:'🧬', name:'Bio-Hacker', desc:'Days hitting 10+ FDA daily goals', unit:'d', get:m => m.bio10Days },
  { id:'bio_perf', cat:'nutrition', icon:'💎', name:'Perfectionist', desc:'Days hitting ALL 15 FDA daily goals', unit:'d', get:m => m.bioPerfectDays },
  { id:'trifecta', cat:'nutrition', icon:'🎯', name:'Macro Master', desc:'Days hitting Calories, Protein, Carbs & Fat', unit:'d', get:m => m.macroTrifectaDays },
  { id:'protein', cat:'nutrition', icon:'🥩', name:'Protein Machine', desc:'Days hitting your scaled Protein goal', unit:'d', get:m => m.nutrientHitDays.protein || 0 },
  { id:'fiber', cat:'nutrition', icon:'🥦', name:'Gut Guardian', desc:'Days hitting your scaled Fiber goal', unit:'d', get:m => m.nutrientHitDays.fiber || 0 },
  { id:'potassium', cat:'nutrition', icon:'🍌', name:'Potassium King', desc:'Days hitting your Potassium target', unit:'d', get:m => m.nutrientHitDays.potassium || 0 },
  { id:'vitd', cat:'nutrition', icon:'☀️', name:'Sunshine Seeker', desc:'Days hitting your Vitamin D target', unit:'d', get:m => m.nutrientHitDays.vitaminD || 0 },
  { id:'calcium', cat:'nutrition', icon:'🥛', name:'Bone Builder', desc:'Days hitting your Calcium target', unit:'d', get:m => m.nutrientHitDays.calcium || 0 },
  { id:'iron', cat:'nutrition', icon:'🧲', name:'Iron Will', desc:'Days hitting your Iron target', unit:'d', get:m => m.nutrientHitDays.iron || 0 },
  { id:'low_sod', cat:'nutrition', icon:'🧂', name:'Sodium Ninja', desc:'Logged days staying under Sodium max', unit:'d', get:m => m.nutrientHitDays.sodium || 0 },
  { id:'low_sug', cat:'nutrition', icon:'🛡️', name:'Sugar Shield', desc:'Logged days staying under Added Sugars max', unit:'d', get:m => m.nutrientHitDays.addedSugars || 0 },

  // ---- DEEP SCIENCE & ANALYSIS (8) ----
  { id:'kna_good', cat:'analysis', icon:'⚖️', name:'Balanced Electrolytes', desc:'Days with Potassium > Sodium (K:Na ≥ 1.0)', unit:'d', get:m => m.knaGoodDays },
  { id:'kna_opt', cat:'analysis', icon:'⚡', name:'Electrolyte Wizard', desc:'Days in ideal K:Na ≥ 1.5 zone', unit:'d', get:m => m.knaOptimalDays },
  { id:'harvard_day', cat:'analysis', icon:'🎓', name:'Harvard Honor Roll', desc:'Days passing the ≤10:1 Carb-to-Fiber ratio', unit:'d', get:m => m.harvardPassDays },
  { id:'harvard_foods', cat:'analysis', icon:'🌾', name:'Whole-Grain Curator', desc:'Saved foods passing Harvard ≤10:1 rule', unit:'', tiers:[1, 3, 6, 12, 20], get:m => m.harvardFoods },
  { id:'navy_ready', cat:'analysis', icon:'⚓', name:'U.S. Navy Certified', desc:'Log Height, Waist & Neck to unlock Navy BF%', unit:'', tiers:[1], get:m => m.navyReady },
  { id:'whtr_ok', cat:'analysis', icon:'📐', name:'Golden Waistline', desc:'Waist-to-Height Ratio under 0.50', unit:'', tiers:[1], get:m => m.whtrHealthy },
  { id:'tdee_ready', cat:'analysis', icon:'📈', name:'Metabolic Decoder', desc:'Unlock 42-day Real Adaptive TDEE', unit:'', tiers:[1], get:m => m.adaptiveReady },
  { id:'early_zen', cat:'analysis', icon:'🌙', name:'Circadian Sync', desc:'Last meal <8:30 PM followed by balanced HRV', unit:'d', get:m => m.earlyCutoffZenDays },

  // ---- GARMIN WATCH (10) ----
  { id:'garmin_sync', cat:'garmin', icon:'⌚', name:'Watch Linked', desc:'Days synced from your Garmin watch', unit:'d', tiers:[1, 7, 14, 30, 60, 120], get:m => m.garminSyncedDays },
  { id:'step_8k', cat:'garmin', icon:'👟', name:'Daily Mover', desc:'Garmin days hitting 8,000+ steps', unit:'d', get:m => m.step8kDays },
  { id:'step_10k', cat:'garmin', icon:'🚶', name:'10K Club', desc:'Garmin days hitting 10,000+ steps', unit:'d', get:m => m.step10kDays },
  { id:'step_15k', cat:'garmin', icon:'🥾', name:'Trail Crusher', desc:'Garmin days hitting 15,000+ steps', unit:'d', get:m => m.step15kDays },
  { id:'act_600', cat:'garmin', icon:'🔥', name:'Active Furnace', desc:'Days burning 600+ active kcal', unit:'d', get:m => m.active600Days },
  { id:'act_1000', cat:'garmin', icon:'🌋', name:'Calorie Inferno', desc:'Monster days burning 1,000+ active kcal', unit:'d', get:m => m.active1000Days },
  { id:'int_150', cat:'garmin', icon:'❤️‍🔥', name:'WHO Cardio Champ', desc:'Hit 150+ Intensity Minutes this week', unit:'', tiers:[1], get:m => m.wkIntensityHit },
  { id:'vig_30', cat:'garmin', icon:'💨', name:'Redline Engine', desc:'Days with 30+ Vigorous Intensity Minutes', unit:'d', get:m => m.vig30Days },
  { id:'hrv_zen', cat:'garmin', icon:'💓', name:'Zen Recovery', desc:'Nights with HRV inside your balanced range', unit:'d', get:m => m.balancedHrvDays },
  { id:'rhr_fit', cat:'garmin', icon:'🫀', name:'Athlete Idle', desc:'Days with Resting HR ≤ 55 bpm', unit:'d', get:m => m.lowRhrDays },

  // ---- SPENDING & VALUE (8) ----
  { id:'priced_days', cat:'spending', icon:'🧾', name:'Receipt Keeper', desc:'Days logged with food cost tracking', unit:'d', get:m => m.pricedDays },
  { id:'budget_15', cat:'spending', icon:'💵', name:'Frugal Chef', desc:'Full days (≥1,200 kcal) under $15', unit:'d', get:m => m.budget15Days },
  { id:'budget_10', cat:'spending', icon:'🪙', name:'Budget Wizard', desc:'Full days (≥1,200 kcal) under $10', unit:'d', get:m => m.budget10Days },
  { id:'penny_1k', cat:'spending', icon:'📉', name:'Efficiency Freak', desc:'Full days under $4.00 per 1,000 kcal', unit:'d', get:m => m.pennyPincherDays },
  { id:'pro_val', cat:'spending', icon:'🏷️', name:'Protein Bargain Hunter', desc:'Saved foods delivering ≥20g protein per $1', unit:'', tiers:[1, 3, 6, 12], get:m => m.highValProFoods },
  { id:'high_roller', cat:'spending', icon:'💸', name:'High Roller', desc:'Single days spending $35+ on food', unit:'d', get:m => m.highRollerDays },
  { id:'treat_50', cat:'spending', icon:'🍾', name:'Treat Yourself', desc:'Splurge days spending $50+ on food', unit:'d', get:m => m.treatYourselfDays },
  { id:'lean_mo', cat:'spending', icon:'🏦', name:'Lean Grocery Month', desc:'Months with 15+ logged days under $250', unit:'mo', tiers:[1, 3, 6, 12], get:m => m.leanMonths },
  { id:'big_mo', cat:'spending', icon:'🛍️', name:'Foodie Month', desc:'Months spending $400+ on food', unit:'mo', tiers:[1, 3, 6, 12], get:m => m.bigSpendMonths },

  // ---- CHAOS / QUIRKY / "BAD" ACHIEVEMENTS (10) ----
  { id:'fast_day', cat:'chaos', bad:true, icon:'👻', name:'Accidental Fast', desc:'Past days with 0 kcal logged between active days', unit:'d', get:m => m.fastDays },
  { id:'feast', cat:'chaos', bad:true, icon:'🦖', name:'Feast Mode', desc:'Days blowing past calorie goal by +800 kcal', unit:'d', get:m => m.feastDays },
  { id:'salt_lick', cat:'chaos', bad:true, icon:'🧂', name:'Salt Lick', desc:'Days exceeding 150% of your Sodium max', unit:'d', get:m => m.saltLickDays },
  { id:'sweet_tooth', cat:'chaos', bad:true, icon:'🍩', name:'Sweet Tooth', desc:'Days exceeding your Added Sugars max', unit:'d', get:m => m.sweetToothDays },
  { id:'gremlin', cat:'chaos', bad:true, icon:'🦇', name:'Midnight Gremlin', desc:'Days logging food after 11:30 PM', unit:'d', get:m => m.midnightGremlinDays },
  { id:'omad', cat:'chaos', bad:true, icon:'🍔', name:'One-Meal Monster', desc:'Single food entries packing 1,200+ kcal', unit:'d', get:m => m.omadDays },
  { id:'couch', cat:'chaos', bad:true, icon:'🛋️', name:'Couch Potato', desc:'Completed Garmin days under 2,000 steps', unit:'d', get:m => m.couchDays },
  { id:'hrv_tank', cat:'chaos', bad:true, icon:'🪫', name:'Running on Fumes', desc:'Garmin nights with LOW HRV status', unit:'d', get:m => m.lowHrvDays },
  { id:'red_alert', cat:'chaos', bad:true, icon:'🚨', name:'Red Alert', desc:'Days with 3+ nutrients in the red zone', unit:'d', get:m => m.redAlertDays },
  { id:'zero_fib', cat:'chaos', bad:true, icon:'🍞', name:'Zero-Fiber Rebel', desc:'Full days (≥1,500 kcal) with under 5g fiber', unit:'d', get:m => m.zeroFiberDays }
];

export function renderAchievementsTab() {
  bindAchFilter();
  const grid = document.getElementById('achGrid');
  const pill = document.getElementById('achCountPill');
  if (!grid || !pill) return;

  const m = buildMetrics();
  let totalLevels = 0;
  let unlockedCount = 0;

  const evaluated = ACHIEVEMENT_DEFS.map(a => {
    const val = a.get(m);
    const { level, nextGoal } = resolveEvergreenTier(val, a.tiers);
    if (level > 0) {
      unlockedCount++;
      totalLevels += level;
    }
    const pct = nextGoal > 0 ? Math.min(100, Math.round((val / nextGoal) * 100)) : 100;
    return { ...a, val, level, nextGoal, pct };
  });

  pill.textContent = `${unlockedCount}/${ACHIEVEMENT_DEFS.length} · Lv.${totalLevels}`;

  const visible = achFilter === 'all' ? evaluated : evaluated.filter(a => a.cat === achFilter);
  // Sort: unlocked first (highest level first), then closest to next tier
  visible.sort((a, b) => (b.level > 0) - (a.level > 0) || b.level - a.level || b.pct - a.pct);

  grid.innerHTML = visible.map(a => {
    const cls = a.level > 0 ? (a.bad ? 'unlocked bad-ach' : 'unlocked') : '';
    const lvBadge = a.level > 0 ? `<span class="ach-lv-badge num">Lv.${a.level}</span>` : '';
    return `
      <div class="ach-tile ${cls}">
        <div class="ach-head-row">
          <div class="ach-ico">${a.icon}</div>
          ${lvBadge}
        </div>
        <div class="ach-name">${esc(a.name)}</div>
        <div class="ach-desc">${esc(a.desc)}</div>
        <div class="ach-prog num">${a.val.toLocaleString()}${a.unit} / ${a.nextGoal.toLocaleString()}${a.unit}</div>
        <div class="ach-bar"><div class="ach-bar-fill" style="width:${a.pct}%;"></div></div>
      </div>
    `;
  }).join('');
}
