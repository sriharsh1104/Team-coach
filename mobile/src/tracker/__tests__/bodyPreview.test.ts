import {
  categoryForBmi,
  fmtKg,
  parseDecimal,
  previewBmi,
} from '../bodyPreview';

describe('bodyPreview', () => {
  it('mirrors the backend BMI categories at every edge', () => {
    expect(categoryForBmi(18.4)).toBe('underweight');
    expect(categoryForBmi(18.5)).toBe('healthy');
    expect(categoryForBmi(22.9)).toBe('healthy');
    expect(categoryForBmi(23)).toBe('overweight');
    expect(categoryForBmi(24.9)).toBe('overweight');
    expect(categoryForBmi(25)).toBe('obesity');
    expect(categoryForBmi(35)).toBe('severeObesity');
    // Uses the 1-decimal value the user sees.
    expect(categoryForBmi(22.96)).toBe('overweight');
  });

  it('previews BMI while typing and stays empty until both values are valid', () => {
    expect(previewBmi('', '70')).toBeNull();
    expect(previewBmi('170', '')).toBeNull();
    expect(previewBmi('50', '70')).toBeNull();
    expect(previewBmi('170', '10')).toBeNull();
    expect(previewBmi('abc', '70')).toBeNull();
    expect(previewBmi('170', '80')).toEqual({
      bmi: 27.7,
      category: 'obesity',
      label: 'Obesity',
    });
    expect(previewBmi('170', '62')).toMatchObject({
      bmi: 21.5,
      category: 'healthy',
    });
  });

  it('accepts a decimal comma', () => {
    expect(parseDecimal('70,5')).toBe(70.5);
    expect(parseDecimal('  ')).toBeNull();
    expect(previewBmi('170', '62,5')).not.toBeNull();
  });

  it('formats kilograms without a trailing .0', () => {
    expect(fmtKg(4)).toBe('4');
    expect(fmtKg(13.8)).toBe('13.8');
  });
});
