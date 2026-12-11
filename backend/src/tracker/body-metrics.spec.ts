import { bodyCategoryFor, computeBodyMetrics } from './body-metrics';

describe('computeBodyMetrics', () => {
  it('returns null until both height and weight are valid', () => {
    expect(
      computeBodyMetrics({ heightCm: null, weightKg: 70, stepGoal: 10000 }),
    ).toBeNull();
    expect(
      computeBodyMetrics({ heightCm: 170, weightKg: undefined, stepGoal: 10000 }),
    ).toBeNull();
    expect(
      computeBodyMetrics({ heightCm: 50, weightKg: 70, stepGoal: 10000 }),
    ).toBeNull();
    expect(
      computeBodyMetrics({ heightCm: 170, weightKg: 10, stepGoal: 10000 }),
    ).toBeNull();
  });

  it('matches the plan example: 170 cm, 80 kg, 8,000 steps', () => {
    const m = computeBodyMetrics({ heightCm: 170, weightKg: 80, stepGoal: 8000 })!;
    expect(m.bmi).toBe(27.7);
    expect(m.category).toBe('obesity');
    expect(m.categoryLabel).toBe('Obesity');
    expect(m.healthyMinKg).toBe(53.5);
    expect(m.healthyMaxKg).toBe(66.2);
    expect(m.excessKg).toBe(13.8);
    expect(m.belowHealthyKg).toBe(0);
    expect(m.firstLossKg).toBe(4);
    expect(m.proteinRefKg).toBe(63.6);
    expect(m.proteinMinG).toBe(76);
    expect(m.proteinMaxG).toBe(102);
    expect(m.proteinSuggestG).toBe(89);
    expect(m.proteinFloorG).toBe(53);
    expect(m.proteinCerealFloorG).toBe(64);
    expect(m.weeklyActivityMin).toBe(300);
    expect(m.strengthDaysPerWeek).toBe(2);
    expect(m.goalWalkMin).toBe(80);
    expect(m.extraModerateMinPerDay).toBe(0);
    expect(m.startGently).toBe(true);
    expect(m.weightLossPlan).toBe(true);
  });

  it('matches the plan example: 170 cm, 62 kg, 6,000 steps (healthy)', () => {
    const m = computeBodyMetrics({ heightCm: 170, weightKg: 62, stepGoal: 6000 })!;
    expect(m.bmi).toBe(21.5);
    expect(m.category).toBe('healthy');
    expect(m.excessKg).toBe(0);
    expect(m.firstLossKg).toBeNull();
    expect(m.proteinRefKg).toBe(62);
    expect(m.proteinMinG).toBe(74);
    expect(m.proteinMaxG).toBe(99);
    expect(m.proteinSuggestG).toBe(87);
    expect(m.weeklyActivityMin).toBe(150);
    expect(m.strengthDaysPerWeek).toBe(2);
    expect(m.goalWalkMin).toBe(60);
    expect(m.extraModerateMinPerDay).toBe(0);
    expect(m.startGently).toBe(false);
    expect(m.weightLossPlan).toBe(false);
  });

  it('shows how far below the healthy range and offers no weight-loss plan', () => {
    const m = computeBodyMetrics({ heightCm: 170, weightKg: 50, stepGoal: 5000 })!;
    expect(m.category).toBe('underweight');
    expect(m.belowHealthyKg).toBe(3.5);
    expect(m.excessKg).toBe(0);
    expect(m.weightLossPlan).toBe(false);
    expect(m.proteinRefKg).toBe(50);
  });

  it('asks for extra walking minutes when the step goal is small', () => {
    const m = computeBodyMetrics({ heightCm: 170, weightKg: 80, stepGoal: 3000 })!;
    // 300 min/week ≈ 43 min/day, 3,000 steps ≈ 30 min.
    expect(m.extraModerateMinPerDay).toBe(13);
  });

  it('gives overweight users 3 strength days and no gentle-start flag', () => {
    const m = computeBodyMetrics({ heightCm: 170, weightKg: 68, stepGoal: 10000 })!;
    expect(m.bmi).toBe(23.5);
    expect(m.category).toBe('overweight');
    expect(m.strengthDaysPerWeek).toBe(3);
    expect(m.startGently).toBe(false);
    expect(m.weightLossPlan).toBe(true);
  });
});

describe('bodyCategoryFor', () => {
  it.each([
    [18.4, 'underweight'],
    [18.5, 'healthy'],
    [22.9, 'healthy'],
    [23.0, 'overweight'],
    [24.9, 'overweight'],
    [25.0, 'obesity'],
    [34.9, 'obesity'],
    [35.0, 'severeObesity'],
  ])('BMI %s is %s', (bmi, category) => {
    expect(bodyCategoryFor(bmi)).toBe(category);
  });

  it('uses the 1-decimal BMI shown to the user at the edges', () => {
    expect(bodyCategoryFor(22.96)).toBe('overweight');
    expect(bodyCategoryFor(22.94)).toBe('healthy');
  });
});
