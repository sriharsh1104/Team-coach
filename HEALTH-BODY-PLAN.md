# Health Body Plan

Status: implemented. Backend: `backend/src/tracker/body-metrics.ts`. Mobile: `mobile/src/screens/tracker/BodyInsights.tsx` and the Edit Goals sheet in `HealthScreen.tsx`.

Differences from the first proposal: BMI categories are Underweight, Healthy Weight, Overweight, Obesity, and Severe Obesity (35 and above). The extra 27.6 grade from the 2025 Indian revision is not used. The Edit Goals sheet also shows a live BMI chip while typing; saved numbers always come from the backend. Run `npm run prisma:migrate:deploy:<env>` in `backend` to add the `heightCm` column.

This plan adds height, BMI, healthy-weight range, excess weight, daily protein, and an activity plan beside walking to the existing Health tracker. The user sets their own step goal, weight, and height. The app calculates the rest from those values.

## What exists today

- Mobile Health screen lets the user edit daily step goal and weight.
- Step goal default is `10000` until the user changes it. Allowed range stays `1000`–`100000`.
- Weight is optional, stored as `HealthGoal.weightKg`, and used only for the calorie estimate: `steps * weightKg * 0.0005`.
- Height is not stored, so BMI cannot be calculated yet.
- Health tracking lives on mobile. The website has no personal Health tracker screen.

## What the user will set

| Field | Who sets it | Stored as | Range |
| --- | --- | --- | --- |
| Daily step goal | User | `stepGoal` | 1,000–100,000 |
| Weight | User | `weightKg` | 20–400 kg |
| Height | User | `heightCm` (new) | 100–250 cm |

Until height and weight are both saved, steps, heart points, streak, and badges keep working. BMI, protein, excess weight, and the activity plan stay hidden, with a prompt to add height and weight.

The step goal stays the user's choice. The app will suggest a walking target from the activity plan, and will not overwrite the goal they saved.

## Calculations

All derived numbers are computed on the backend from saved height and weight, then returned with today's Health data. The mobile screen displays those values. Height and weight stay the source of truth; BMI is not stored separately.

### BMI

```
heightM = heightCm / 100
bmi = weightKg / (heightM * heightM)
```

Show BMI to 1 decimal place.

Adult categories used for this app follow India guidance, because overweight and obesity risk in Indian adults starts at a lower BMI than the international WHO cutoffs.

| Category | BMI (kg/m²) | Source |
| --- | --- | --- |
| Underweight | below 18.5 | WHO adult underweight cutoff; later Indian revision uses 18.5–22.99 as normal |
| Healthy | 18.5–22.9 | Indian adult healthy range ending just below overweight |
| Overweight | 23.0–24.9 | MoHFW / Indian Consensus |
| Obesity | 25.0 and above | MoHFW / Indian Consensus |
| Higher obesity | 27.6 and above | 2025 Indian revision, grade III |
| Morbid obesity | 35.0 and above | MoHFW FAQ |

WHO international labels, shown only as a secondary note if useful later: overweight from 25, obesity from 30. The main screen uses the India categories above.

BMI is a screening estimate. It does not separate muscle from fat, and it is less reliable for pregnancy, under-18s, and older adults.

### Healthy weight for this height

```
healthyMinKg = 18.5 * heightM * heightM
healthyMaxKg = 22.9 * heightM * heightM
```

Show both values rounded to 1 decimal, for example `53.5–66.2 kg`.

### How much overweight, or underweight

```
excessKg = max(0, weightKg - healthyMaxKg)
belowHealthyKg = max(0, healthyMinKg - weightKg)
```

- If `excessKg > 0`, show how many kg the current weight is above the top of the healthy range for that height.
- If weight is inside the healthy range, show that it is within the healthy range for this height.
- If `belowHealthyKg > 0`, show how many kg the current weight is below the healthy range. Do not show a weight-loss plan.

Also show a first milestone of about 5% of current body weight when `excessKg` is greater than that amount. CDC notes that a modest loss around 5% can improve blood pressure, cholesterol, and blood sugar.

Pace, shown as an estimate only:

- CDC and NHS describe gradual loss of about 0.5–1 kg per week as easier to maintain.
- MoHFW obesity FAQ describes about 1 kg per month as a realistic longer-term aim, and advises against crash plans.
- The screen will say gradual loss is the aim, and will not promise a finish date.

### Daily protein

Two numbers are useful, and both will be shown.

1. Minimum for healthy Indian adults, ICMR-NIN 2020:
   - `0.83 g` quality protein per kg body weight per day.
   - `1.0 g` per kg per day when the diet is mostly cereal-based with lower-quality protein.
2. Suggested intake for activity and for keeping muscle while managing weight:
   - `1.2–1.6 g` per kg per day for the general adult population (ISSN position on diets for body-weight reduction; also the 2025–2030 Dietary Guidelines for Americans range cited there).
   - `1.6–2.2 g` per kg is the resistance-training range. The default plan uses `1.2–1.6`, because the app does not know whether the user trains with weights.

Reference weight for the suggested range:

- If BMI is below 23, use current weight.
- If BMI is 23 or higher, use the weight that equals BMI 22.0 for that height. ISSN advises ideal or target body weight for people with obesity, because current weight overestimates protein need when a large share of mass is fat.

```
proteinRefKg = bmi >= 23 ? 22.0 * heightM * heightM : weightKg
proteinMinG = round(1.2 * proteinRefKg)
proteinMaxG = round(1.6 * proteinRefKg)
proteinSuggestG = round(1.4 * proteinRefKg)
proteinFloorG = round((bmi >= 23 ? 0.83 : 0.83) * proteinRefKg)
```

The floor uses the same reference weight so a heavier person is not given a minimum based on fat mass alone. The cereal-based floor is `1.0 * proteinRefKg`.

Show: suggested grams per day, the 1.2–1.6 g/kg range, and the ICMR minimum.

Food examples, kept short: dal with rice or roti, milk, curd, paneer, eggs, soy, fish, chicken. ICMR-NIN notes that cereals plus pulses, with milk, improve protein quality.

This is a general adult estimate. People with kidney disease, pregnancy, or a prescribed diet should follow a clinician.

### Activity besides walking

Walking still counts. The extra plan covers what walking does not: weekly aerobic minutes, and muscle-strengthening work.

WHO adult guidance:

- 150–300 minutes per week of moderate aerobic activity, or 75–150 minutes of vigorous activity.
- Muscle-strengthening for all major muscle groups on 2 or more days per week.

Weight-management guidance:

- ACSM: at least 150 minutes per week of moderate activity for health; about 200–300 minutes per week supports longer-term weight loss. Activity above about 250 minutes per week is associated with more meaningful weight loss. Resistance training helps fat-free mass and function.
- US Physical Activity Guidelines: substantial weight loss, or keeping a large loss off, may need more than 300 minutes per week of moderate activity. Calorie reduction plus activity works better than either alone.
- MoHFW obesity FAQ: for obesity, start with walking and mild yoga; intensity can rise as weight comes down. Yoga and daily movement such as stairs also help.

Step-to-minute conversion used only as an estimate:

- About 100 steps per minute matches moderate walking in adults, and 3,000 steps in 30 minutes is the public-health equivalent.
- `walkMinutes ≈ steps / 100`.
- Daily steps include slow walking, so this is a planning figure.

Plan rules:

| Situation | Weekly moderate activity aim | Strength | Start note |
| --- | --- | --- | --- |
| Underweight | 150 min/week | 2 days/week | No weight-loss target |
| Healthy | 150–300 min/week | 2 days/week | Keep current weight |
| Overweight (BMI 23.0–24.9) | 250–300 min/week | 2–3 days/week | Walk plus strength |
| Obesity (BMI 25 and above) | Build toward 300 min/week | 2 days/week after the start phase | Walking and gentle mobility first; add strength when joints feel ready |

Extra minutes beyond the user's step goal:

```
weeklyAimMin = underweight or healthy ? 150 : 300
dailyAimMin = round(weeklyAimMin / 7)
goalWalkMin = round(stepGoal / 100)
extraModerateMinPerDay = max(0, dailyAimMin - goalWalkMin)
```

If the step goal already covers the daily aerobic share, extra cardio minutes can be 0. Strength work is still recommended, because walking does not replace muscle-strengthening.

Example strength session, bodyweight, about 20–30 minutes: sit-to-stand or squat, incline push-up, hip hinge or glute bridge, row with a bag or band if available, and a short plank. Two sessions a week, with a rest day between them.

Today's approximate walking minutes can be shown from today's steps, labeled as an estimate.

## Worked examples

Height 170 cm, weight 80 kg, step goal 8,000:

- BMI = `80 / 1.70²` = `27.7`, Obesity on the India scale.
- Healthy range ≈ `53.5–66.2 kg`.
- About `13.8 kg` above the healthy range.
- 5% of current weight ≈ `4.0 kg`.
- Protein reference weight at BMI 22 ≈ `63.6 kg`.
- Suggested protein ≈ `76–102 g/day`, around `89 g`.
- ICMR floor on that reference weight ≈ `53 g`, cereal-based floor ≈ `64 g`.
- Weekly activity aim `300 min`, about `43 min/day`.
- Step goal of 8,000 is about `80 min` of walking, so extra cardio minutes are `0`. Strength still applies, starting gently because BMI is in the obesity range.

Height 170 cm, weight 62 kg, step goal 6,000:

- BMI = `21.5`, Healthy.
- Excess weight `0`.
- Protein uses current weight: about `74–99 g/day`, around `87 g`.
- Weekly activity aim `150 min`, about `21 min/day`.
- Step goal of 6,000 is about `60 min`, so extra cardio minutes are `0`. Strength on 2 days a week still applies.

## Backend

1. Add nullable `heightCm` to `HealthGoal`, with a Prisma migration.
2. Accept `heightCm` on `PATCH /tracker/health/goals`, validated to 100–250.
3. Add a pure calculation helper and unit tests for BMI, category edges, healthy range, excess or deficit kg, protein reference weight, and extra activity minutes.
4. Return a `body` object from goals and today's Health payload:

```ts
body: null | {
  heightCm: number;
  weightKg: number;
  bmi: number;
  category: 'underweight' | 'healthy' | 'overweight' | 'obesity' | 'higherObesity' | 'morbidObesity';
  categoryLabel: string;
  healthyMinKg: number;
  healthyMaxKg: number;
  excessKg: number;
  belowHealthyKg: number;
  firstLossKg: number | null;
  proteinFloorG: number;
  proteinCerealFloorG: number;
  proteinMinG: number;
  proteinMaxG: number;
  proteinSuggestG: number;
  weeklyActivityMin: number;
  strengthDaysPerWeek: number;
  extraModerateMinPerDay: number;
  goalWalkMin: number;
  startGently: boolean;
  weightLossPlan: boolean;
}
```

`body` is `null` until both height and weight are present.

5. `getGoals`, `updateGoals`, and `getToday` include `heightCm` and `body`.
6. Existing calorie estimate stays as it is.
7. Update the privacy policy text so height and weight used for this guidance are described as stored Health data.

## Mobile UI

Match the current Health screen: same cards, borders, type scale, theme colors, and Title Case headings.

1. Edit Goals modal adds **Height (cm)** next to daily steps and weight. Save sends `stepGoal`, `weightKg`, and `heightCm`.
2. If height or weight is missing, a card asks the user to add both so BMI and the daily plan can be calculated. The pencil button opens the same modal.
3. After save, reload today's data so the new cards appear immediately.
4. New cards, in this order, below Heart Points and above Streak:
   - **Body**: BMI, category, healthy weight range, and either excess kg, within-range text, or kg below range.
   - **Protein**: suggested grams per day, the range, and the ICMR minimum.
   - **Activity Plan**: weekly minutes, strength days, extra minutes beyond the step goal, and the gentle-start note when BMI is in the obesity range.
5. A short line under these cards: adult estimates, not medical advice. BMI does not separate muscle and fat.
6. Past-day view can show the same body cards from current height and weight, since those are profile values. Step totals stay tied to the selected day.
7. History footer stays unchanged unless calories are already shown there.

No separate website Health screen is in this change, because personal Health tracking is currently mobile-only. The API shape stays reusable if a web screen is added later.

## Tests

- Helper tests for the two worked examples and for category boundaries at 18.5, 23.0, 25.0, 27.6, and 35.0.
- Underweight result has `weightLossPlan: false` and `excessKg: 0`.
- Missing height or weight returns `body: null`.
- Goal update stores height and returns the calculated body object.
- Existing step, streak, badge, and calorie tests keep passing.

## Out of scope unless requested later

- Age, sex, waist measurement, food logging, or a calorie prescription. A reliable daily calorie target needs those inputs.
- Changing the user's step goal automatically.
- Medical diagnosis, diet prescription, or supplement advice.
- Web Health UI.

## Sources

- WHO, BMI calculation and adult categories: https://www.who.int/news-room/fact-sheets/detail/obesity-and-overweight and https://apps.who.int/nutrition/landscape/help.aspx?helpid=420
- CDC adult BMI: https://www.cdc.gov/bmi/adult-calculator/bmi-categories.html
- CDC healthy weight loss: https://www.cdc.gov/healthy-weight-growth/losing-weight/
- MoHFW / NCDC obesity FAQ, India cutoffs, exercise start, and realistic pace: https://ncdc.mohfw.gov.in/uploads/pdf/Obesity%20English%20FAQs.pdf
- Indian Consensus 2009, overweight 23.0–24.9 and obesity from 25: https://pmc.ncbi.nlm.nih.gov/articles/PMC10645500/
- 2025 revised Indian BMI grades, normal 18.5–22.99: https://www.cmcendovellore.org/pub/2025/revised-definition-of-obesity-in-asian-indians-living-in-india.pdf
- ICMR-NIN 2020 protein RDA 0.83 g/kg, and 1 g/kg for cereal-based diets: https://nin.res.in/rdabook/brief_note.pdf
- ISSN position stand, protein 1.2–1.6 g/kg and ideal-weight basis for obesity: https://www.tandfonline.com/doi/full/10.1080/15502783.2026.2740266
- WHO physical activity guidelines for adults: https://www.who.int/publications/i/item/9789240015128
- ACSM physical activity position for weight loss and maintenance: https://pubmed.ncbi.nlm.nih.gov/19127177
- Walking cadence of about 100 steps/min as moderate intensity: https://pmc.ncbi.nlm.nih.gov/articles/PMC6029645/
- NHS weight-loss pace of 0.5–1 kg per week: https://www.nhs.uk/conditions/overweight-and-obesity/
