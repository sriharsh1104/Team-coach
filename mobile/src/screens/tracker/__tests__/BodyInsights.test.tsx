import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { BodyMetrics } from '../../../api/tracker';
import { ThemeProvider } from '../../../theme/ThemeContext';
import { BodyInsights, BodySetupCard } from '../BodyInsights';

const obesity: BodyMetrics = {
  heightCm: 170,
  weightKg: 80,
  bmi: 27.7,
  category: 'obesity',
  categoryLabel: 'Obesity',
  healthyMinKg: 53.5,
  healthyMaxKg: 66.2,
  excessKg: 13.8,
  belowHealthyKg: 0,
  firstLossKg: 4,
  proteinFloorG: 53,
  proteinCerealFloorG: 64,
  proteinMinG: 76,
  proteinMaxG: 102,
  proteinSuggestG: 89,
  proteinRefKg: 63.6,
  weeklyActivityMin: 300,
  strengthDaysPerWeek: 2,
  extraModerateMinPerDay: 0,
  goalWalkMin: 80,
  startGently: true,
  weightLossPlan: true,
};

const healthy: BodyMetrics = {
  ...obesity,
  weightKg: 62,
  bmi: 21.5,
  category: 'healthy',
  categoryLabel: 'Healthy Weight',
  excessKg: 0,
  firstLossKg: null,
  proteinRefKg: 62,
  proteinFloorG: 51,
  proteinCerealFloorG: 62,
  proteinMinG: 74,
  proteinMaxG: 99,
  proteinSuggestG: 87,
  weeklyActivityMin: 150,
  goalWalkMin: 60,
  startGently: false,
  weightLossPlan: false,
};

const wrap = (ui: React.ReactElement) =>
  render(<ThemeProvider>{ui}</ThemeProvider>);

describe('BodyInsights', () => {
  it('shows BMI, healthy range, excess weight, protein, and a gentle activity plan', () => {
    wrap(<BodyInsights body={obesity} steps={4000} isToday />);

    expect(screen.getByText('27.7')).toBeTruthy();
    expect(screen.getByText('Obesity')).toBeTruthy();
    expect(screen.getByText('53.5–66.2 kg')).toBeTruthy();
    expect(
      screen.getByText('13.8 kg above the healthy range for your height'),
    ).toBeTruthy();
    expect(screen.getByText(/First goal: lose about 4 kg/)).toBeTruthy();

    expect(screen.getAllByText('89').length).toBeGreaterThan(0);
    expect(screen.getByText('Aim for 76–102 g (1.2–1.6 g per kg)')).toBeTruthy();
    expect(screen.getByText(/Based on 63.6 kg/)).toBeTruthy();

    expect(screen.getByText('300')).toBeTruthy();
    expect(screen.getByText('Walking today ≈ 40 of 43 min')).toBeTruthy();
    expect(screen.getByText('Walking Covers It')).toBeTruthy();
    expect(screen.getByText('Strength 2 Days A Week')).toBeTruthy();
    expect(screen.getByText('Start Gently')).toBeTruthy();
  });

  it('shows a within-range message and no weight-loss advice when healthy', () => {
    wrap(<BodyInsights body={healthy} steps={9000} isToday={false} />);

    expect(screen.getByText('Healthy Weight')).toBeTruthy();
    expect(
      screen.getByText('Within the healthy range for your height'),
    ).toBeTruthy();
    expect(screen.queryByText(/First goal/)).toBeNull();
    expect(screen.queryByText('Start Gently')).toBeNull();
    expect(screen.queryByText('Pair It With Food')).toBeNull();
    expect(screen.queryByText(/Based on/)).toBeNull();
    expect(screen.getByText('Walked that day ≈ 90 of 21 min · done')).toBeTruthy();
  });

  it('asks for extra minutes when the step goal does not cover the day', () => {
    wrap(
      <BodyInsights
        body={{ ...obesity, goalWalkMin: 30, extraModerateMinPerDay: 13 }}
        steps={0}
        isToday
      />,
    );
    expect(screen.getByText('Add Brisk Activity')).toBeTruthy();
    expect(screen.getByText(/About 13 min a day/)).toBeTruthy();
  });

  it('shows how far below the healthy range for underweight users', () => {
    wrap(
      <BodyInsights
        body={{
          ...healthy,
          weightKg: 50,
          bmi: 17.3,
          category: 'underweight',
          categoryLabel: 'Underweight',
          belowHealthyKg: 3.5,
        }}
        steps={0}
        isToday
      />,
    );
    expect(
      screen.getByText('3.5 kg below the healthy range for your height'),
    ).toBeTruthy();
    expect(screen.getByText(/No weight-loss target/)).toBeTruthy();
  });
});

describe('BodySetupCard', () => {
  it('prompts for both values and opens the editor', () => {
    const onAdd = jest.fn();
    wrap(<BodySetupCard hasHeight={false} hasWeight={false} onAdd={onAdd} />);
    expect(screen.getByText('Add your height and weight')).toBeTruthy();
    fireEvent.press(screen.getByText('Add Details'));
    expect(onAdd).toHaveBeenCalled();
  });

  it('only asks for what is missing', () => {
    wrap(<BodySetupCard hasHeight hasWeight={false} onAdd={jest.fn()} />);
    expect(screen.getByText('Add your weight')).toBeTruthy();
    expect(screen.getByText('Add Weight')).toBeTruthy();
  });
});
