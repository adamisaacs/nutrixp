NutriXP

An offline-first Progressive Web App (PWA) for personal nutrition tracking, adaptive calorie guidance, recovery correlation, pantry inventory, and food cost analysis.

Built with native ES modules, vanilla CSS, and a Service Worker — zero build step, no frameworks, and local-first storage with optional cloud backup.


What It Does

- Daily Nutrition Scoring — Tracks all 15 FDA mandatory label nutrients across two tiers (Minimum Met and Goal Met), giving a realistic daily baseline alongside optimal targets.

- Auto-Calibrating Calories — Estimates daily calorie needs from personal stats, refines them with rolling Garmin active burn, and gradually calibrates to real weight trends over time. Fuel macros scale automatically while protein and micronutrients stay anchored.

- Logical-Day Cutoff — Lets you set when a day rolls over so late-night meals stay grouped with the right day across logs, timing charts, recaps, and spending totals.

- Foods, Ingredients & Quick Log — Reusable meals and custom ingredients with unit conversion, compact meal filtering, undo support, and smart food recommendations based on remaining gaps, pantry stock, and time of day.

- Pantry & Cost Tracking — Tracks servings on hand, generates a low-stock shopping list, and breaks down spending per day, per 1,000 kcal, and per 50g of protein.

- Trends & Recovery Insights — Consistency heatmaps, weight and body-composition trends, automated week/month recaps, meal timing analysis, science ratios (K:Na and Carb-to-Fiber), and Garmin HRV/RHR recovery correlations.

- Achievements — Multi-tier badges celebrating streaks, nutrition balance, ratios, and cost efficiency.


Sync & Privacy

- All data is stored locally in the browser (localStorage) with full JSON export and import in Settings.

- Optional Garmin Sync and Cloudflare KV Backup connect through your own Worker endpoint.

- Your Sync PIN stays strictly on-device and is never included in backups or exported files.
