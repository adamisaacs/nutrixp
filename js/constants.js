export const APP_VERSION = '0.9.9';

export const APP_THEMES = [
  { id: 'midnight-emerald', name: 'Midnight Emerald', themeColor: '#0c1322', swatches: ['#141e33', '#10b981', '#38bdf8'] },
  { id: 'alpine-cobalt',    name: 'Alpine Cobalt',    themeColor: '#0b162c', swatches: ['#142647', '#06b6d4', '#60a5fa'] },
  { id: 'cyber-violet',     name: 'Cyber Violet',     themeColor: '#131029', swatches: ['#201a42', '#a855f7', '#22d3ee'] },
  { id: 'sunset-coral',     name: 'Sunset Coral',     themeColor: '#1a1122', swatches: ['#291b36', '#fb7185', '#fb923c'] },
  { id: 'oceanic-teal',     name: 'Oceanic Teal',     themeColor: '#091b22', swatches: ['#122e3a', '#14b8a6', '#38bdf8'] },
  { id: 'forest-pine',      name: 'Forest Pine',      themeColor: '#0b1a15', swatches: ['#142d24', '#22c55e', '#a3e635'] },
  { id: 'crimson-forge',    name: 'Crimson Forge',    themeColor: '#1b1116', swatches: ['#2b1a22', '#f43f5e', '#fb923c'] },
  { id: 'twilight-slate',   name: 'Twilight Slate',   themeColor: '#162135', swatches: ['#22324d', '#38bdf8', '#34d399'] }
];
export const STORAGE_KEY = 'nutrixp_v3_state';
export const DEFAULT_WORKER_URL = 'https://nutrixp-garmin-sync.adamisaacs.workers.dev';
export const DEFAULT_CLOUD_USER = 'adamisaacs';

export const ALL_UNITS = ['g', 'oz', 'lb', 'ml', 'fl oz', 'tsp', 'tbsp', 'cup', 'scoop', 'slice', 'piece', 'serving'];
export const WEIGHT_TO_G = { g: 1, oz: 28.349523, lb: 453.59237 };
export const VOL_TO_ML   = { ml: 1, tsp: 4.92892, tbsp: 14.7868, 'fl oz': 29.5735, cup: 236.588 };

export const NUTRIENTS = [
  // Macros & Label Fats/Carbs (10) — all 15 FDA mandatory label nutrients
  // Researched v0.9.5 defaults (NASEM/IOM DRIs, FDA 2020 DVs, AHA optimal caps; 2,000 kcal base)
  { key:'calories',     label:'Calories',            unit:'kcal', group:'macro', dec:0, min:1700, target:2000, warn:null, max:null, scored:true },
  { key:'protein',      label:'Protein',             unit:'g',    group:'macro', dec:1, min:60,   target:120,  warn:null, max:null, scored:true },
  { key:'totalFat',     label:'Total Fat',           unit:'g',    group:'macro', dec:1, min:45,   target:65,   warn:null, max:null, scored:true },
  { key:'satFat',       label:'Saturated Fat',       unit:'g',    group:'macro', dec:1, min:null, target:16,   warn:16,   max:20,   isLimit:true, scored:true },
  { key:'transFat',     label:'Trans Fat',           unit:'g',    group:'macro', dec:1, min:null, target:0,    warn:0.5,  max:2,    isLimit:true, scored:true },
  { key:'cholesterol',  label:'Cholesterol',         unit:'mg',   group:'macro', dec:0, min:null, target:200,  warn:240,  max:300,  isLimit:true, scored:true },
  { key:'totalCarbs',   label:'Total Carbs',         unit:'g',    group:'macro', dec:1, min:130,  target:250,  warn:null, max:null, scored:true },
  { key:'fiber',        label:'Dietary Fiber',       unit:'g',    group:'macro', dec:1, min:20,   target:28,   warn:null, max:null, scored:true },
  { key:'totalSugars',  label:'Total Sugars',        unit:'g',    group:'macro', dec:1, min:null, target:50,   warn:75,   max:100,  isLimit:true, scored:true },
  { key:'addedSugars',  label:'Added Sugars',        unit:'g',    group:'macro', dec:1, min:null, target:25,   warn:36,   max:50,   isLimit:true, scored:true },

  // FDA Mandatory Label Vitamins & Minerals (5)
  // Sodium is an essential electrolyte: min 1,000mg floor, 1,500mg NASEM AI goal, 2,000mg warn, 2,300mg CDRR max
  { key:'sodium',       label:'Sodium',              unit:'mg',   group:'micro', dec:0, min:1000, target:1500, warn:2000, max:2300, scored:true },
  { key:'vitD',         label:'Vitamin D',           unit:'mcg',  group:'micro', dec:1, min:10,   target:15,   warn:75,   max:100,  scored:true },
  { key:'calcium',      label:'Calcium',             unit:'mg',   group:'micro', dec:0, min:800,  target:1000, warn:2000, max:2500, scored:true },
  { key:'iron',         label:'Iron',                unit:'mg',   group:'micro', dec:1, min:6,    target:8,    warn:35,   max:45,   scored:true },
  { key:'potassium',    label:'Potassium',           unit:'mg',   group:'micro', dec:0, min:2600, target:3400, warn:null, max:null, scored:true }
];

export const NUTRIENT_MAP = Object.fromEntries(NUTRIENTS.map(n => [n.key, n]));
export const SCORED_NUTRIENTS = NUTRIENTS.filter(n => n.scored);
// Science-based fuel macros & calorie-ratio limits that scale with daily calorie budget
// (Protein scales with body weight; micros/sodium/cholesterol/transFat stay fixed to RDAs/ULs)
export const CALORIE_SCALED_NUTRIENTS = new Set([
  'totalFat', 'satFat', 'totalCarbs', 'fiber', 'totalSugars', 'addedSugars'
]);

export const DAY_TIERS = [1, 3, 7, 14, 30, 60, 100, 180, 365];
export const ACHIEVEMENTS = [
  { id:'cal-streak',  icon:'🔥', name:'Calorie Streak',    tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Hit calorie goal ${g} ${g===1?'day':'days'} in a row`,         progress: ctx => ctx.bestStreak },
  { id:'days-logged', icon:'📅', name:'Showing Up',        tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Log food on ${g} total ${g===1?'day':'days'}`,                   progress: ctx => ctx.daysLogged },
  { id:'bio-perfect', icon:'💯', name:'Bio-Perfectionist', tiers:DAY_TIERS, step:50,  unit:'d',  desc: g => `Hit all ${SCORED_NUTRIENTS.length}/${SCORED_NUTRIENTS.length} FDA goals on ${g} ${g===1?'day':'days'}`, progress: ctx => ctx.daysPerfectBio },
  { id:'macro-sniper',icon:'🎯', name:'Macro Sniper',      tiers:DAY_TIERS, step:50,  unit:'d',  desc: g => `Hit Cal, Pro, Carbs & Fat on ${g} ${g===1?'day':'days'}`,        progress: ctx => ctx.daysMacroAll },
  { id:'prot-days',   icon:'💪', name:'Protein Machine',   tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Hit Protein goal on ${g} ${g===1?'day':'days'}`,                 progress: ctx => ctx.daysHit('protein') },
  { id:'fiber-days',  icon:'🌿', name:'Fiber Flow',        tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Hit Dietary Fiber goal on ${g} ${g===1?'day':'days'}`,           progress: ctx => ctx.daysHit('fiber') },
  { id:'pot-days',    icon:'⚡', name:'Electrolyte King',  tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Hit Potassium goal on ${g} ${g===1?'day':'days'}`,               progress: ctx => ctx.daysHit('potassium') },
  { id:'vitd-days',   icon:'☀️', name:'Sun Chaser',        tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Hit Vitamin D goal on ${g} ${g===1?'day':'days'}`,               progress: ctx => ctx.daysHit('vitD') },
  { id:'calc-days',   icon:'🦴', name:'Bone Builder',      tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Hit Calcium goal on ${g} ${g===1?'day':'days'}`,                 progress: ctx => ctx.daysHit('calcium') },
  { id:'iron-days',   icon:'🩸', name:'Iron Will',         tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Hit Iron goal on ${g} ${g===1?'day':'days'}`,                    progress: ctx => ctx.daysHit('iron') },
  { id:'salt-ninja',  icon:'🧂', name:'Salt Ninja',        tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Hit Sodium target zone on ${g} logged ${g===1?'day':'days'}`,    progress: ctx => ctx.daysHit('sodium') },
  { id:'sugar-dodge', icon:'🛡️', name:'Sugar Dodger',      tiers:DAY_TIERS, step:100, unit:'d',  desc: g => `Stay under Added Sugars on ${g} logged ${g===1?'day':'days'}`,   progress: ctx => ctx.daysHit('addedSugars') },
  { id:'frugal-fuel', icon:'💸', name:'Frugal Fuel',       tiers:DAY_TIERS, step:50,  unit:'d',  desc: g => `1,500+ kcal under $15 on ${g} ${g===1?'day':'days'}`,            progress: ctx => ctx.daysFrugal },
  { id:'weigh-ins',   icon:'⚖️', name:'Scale Tracker',     tiers:DAY_TIERS, step:50,  unit:'',   desc: g => `Log ${g} ${g===1?'weigh-in':'weigh-ins'} on Profile`,             progress: ctx => ctx.weighInCount },
  { id:'log-legend',  icon:'✅', name:'Log Legend',        tiers:[1, 10, 25, 50, 100, 250, 500, 1000], step:500, unit:'', desc: g => `Log ${g.toLocaleString()} total food entries`, progress: ctx => ctx.totalLogEntries },
  { id:'pantry-arch', icon:'🛒', name:'Pantry Architect',  tiers:[1, 5, 10, 20, 35, 50, 75, 100], step:25, unit:'', desc: g => `Add ${g} ingredients to your library`,            progress: ctx => ctx.ingCount },
  { id:'menu-master', icon:'🍽️', name:'Menu Master',       tiers:[1, 3, 5, 10, 20, 30, 50], step:25, unit:'', desc: g => `Build ${g} saved go-to foods`,                        progress: ctx => ctx.foodCount },
  { id:'wildcard',    icon:'🥡', name:'Wildcard Eater',    tiers:[1, 3, 5, 10, 20, 50, 100], step:50, unit:'', desc: g => `Track ${g} one-off Quick Log ${g===1?'meal':'meals'}`, progress: ctx => ctx.quickLogCount }
];

export function resolveEvergreenTier(val, tiers, step = 50) {
  let tier = 0;
  let prevGoal = 0;
  for (let i = 0; i < tiers.length; i++) {
    if (val >= tiers[i]) {
      tier = i + 1;
      prevGoal = tiers[i];
    } else {
      return { tier, prevGoal, nextGoal: tiers[i] };
    }
  }
  const last = tiers[tiers.length - 1];
  const extra = Math.floor((val - last) / step);
  tier = tiers.length + extra;
  prevGoal = last + extra * step;
  return { tier, prevGoal, nextGoal: prevGoal + step };
}

export const ICONS = [
  // Drinks & Smoothies
  '🥤','🥛','☕','🍵','🧋','🧃','🧊','💧','🍼','🧉','🍶','🍺','🍷','🍸','🍹','🍾',
  // Fruits & Berries
  '🍓','🍌','🫐','🍎','🍏','🍐','🍊','🍋','🍉','🍇','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🫒','🥑',
  // Veggies, Legumes & Nuts
  '🥗','🥦','🥬','🥒','🌶️','🫑','🌽','🥕','🧄','🧅','🥔','🍠','🍄','🥜','🌰','🫘','🌱','🌿',
  // Breakfast, Bakery & Grains
  '🥣','🥯','🍞','🥐','🥖','🫓','🥨','🥞','🧇','🍳','🥚','🥓','🍚','🍙','🍘','🍛','🍝','🍜','🍲','🍥','🥟','🥡','🥠',
  // Mains, Meat, Seafood & Fast Food
  '🍗','🍖','🥩','🐟','🐠','🦐','🦞','🦀','🦑','🦪','🍣','🍤','🍔','🍕','🌭','🍟','🌮','🌯','🫔','🥙','🧆','🥪',
  // Dairy, Sweets, Snacks & Condiments
  '🧀','🧈','🍦','🍧','🍨','🧁','🍰','🎂','🍮','🥧','🍫','🍬','🍭','🍪','🍩','🍿','🍯','🧂','🥫',
  // Supplements, Pantry & Utensils
  '💊','🧪','🍽️','🥄','🍴','🥢','🫙','🧺','🫘','🫛','🫚','🧂','🧊','🥣','🫕','🥘','🍲','🫔','🥙','🧆','🫓','🥐','🥯','🥖','🥨','🧇','🥞','🧈','🍯','🥫'
];

export const MEAL_TYPES = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch',     label: 'Lunch' },
  { id: 'dinner',    label: 'Dinner' },
  { id: 'snack',     label: 'Snack' }
];

// Open-source food icon datasets (MIT / Apache 2.0 / CC-BY) loaded via Iconify Collection + Batch JSON API
export const ICONIFY_FOOD_PREFIXES = 'fluent-emoji-flat,noto,openmoji,twemoji,emojione,mdi,game-icons,tabler';
export const ICON_PACKS = [
  { id: 'emoji',             label: 'Emoji',    prefix: null },
  { id: 'fluent-emoji-flat', label: 'Fluent',   prefix: 'fluent-emoji-flat' },
  { id: 'noto',              label: 'Noto',     prefix: 'noto' },
  { id: 'openmoji',          label: 'OpenMoji', prefix: 'openmoji' },
  { id: 'twemoji',           label: 'Twemoji',  prefix: 'twemoji' },
  { id: 'emojione',          label: 'EmojiOne', prefix: 'emojione' },
  { id: 'mdi',               label: 'MDI',      prefix: 'mdi' },
  { id: 'game-icons',        label: 'Game',     prefix: 'game-icons' },
  { id: 'tabler',            label: 'Tabler',   prefix: 'tabler' }
];

export const PROFILE_FIELDS = [
  ['pfHeightFt', 'heightFt', ''],
  ['pfHeightIn', 'heightIn', ''],
  ['pfAge', 'age', ''],
  ['pfSex', 'sex', 'male'],
  ['pfGoalWeight', 'goalWeight', '']
];

export const MEAS_FIELDS = [
  { key:'waist', label:'Waist', short:'W', inputId:'wlWaistInput',
    tip:'<strong>Waist (U.S. Navy Standard):</strong> Wrap tape horizontally around your belly button (navel), abdomen relaxed at the end of a normal exhale, morning before eating. Target Waist ÷ Height &lt; 0.50.' },
  { key:'neck', label:'Neck', short:'N', inputId:'wlNeckInput',
    tip:'<strong>Neck (U.S. Navy Standard):</strong> Wrap tape just below the larynx (Adam\'s apple), sloping slightly downward to the front. Keep shoulders relaxed and don\'t flare your neck.' }
];
