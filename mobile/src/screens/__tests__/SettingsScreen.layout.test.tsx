import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SettingsScreen } from '../SettingsScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import { DateTimeFormatProvider } from '../../datetime/DateTimeFormatContext';
import { SectionLayoutProvider } from '../../layout/SectionLayoutContext';
import { useAuth } from '../../auth/AuthContext';

jest.mock('../../auth/AuthContext');

const mockedUseAuth = useAuth as jest.Mock;
const navigation = { navigate: jest.fn() } as any;

beforeEach(() => {
  mockedUseAuth.mockReturnValue({
    user: { id: 'user-1', name: 'Owner Coach', email: 'a@b.com' },
    logout: jest.fn(),
  });
});

describe('SettingsScreen section layout', () => {
  it('lets the user switch Section Layout from Preferences', async () => {
    render(
      <ThemeProvider>
        <DateTimeFormatProvider>
          <SectionLayoutProvider>
            <SettingsScreen navigation={navigation} route={{} as any} />
          </SectionLayoutProvider>
        </DateTimeFormatProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Section Layout')).toBeTruthy();
    });
    expect(screen.getByText('Icon Rail')).toBeTruthy();

    fireEvent.press(screen.getByText('Section Layout'));
    expect(screen.getByText('Classic Sidebar')).toBeTruthy();
    fireEvent.press(screen.getByText('Classic Sidebar'));

    await waitFor(() => {
      expect(screen.getByText('Classic Sidebar')).toBeTruthy();
    });
  });
});
