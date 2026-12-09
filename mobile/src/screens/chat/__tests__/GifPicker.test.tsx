import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { GifPicker } from '../GifPicker';
import * as chatApi from '../../../api/chat';
import { ThemeProvider } from '../../../theme/ThemeContext';

jest.mock('../../../api/chat');

const mockedChatApi = chatApi as jest.Mocked<typeof chatApi>;

const GIF = {
  id: 'g1',
  url: 'https://media.giphy.com/g1/giphy.gif',
  previewUrl: 'https://media.giphy.com/g1/200.gif',
  width: 480,
  height: 270,
};

function renderPicker(query: string, onPick = jest.fn()) {
  render(
    <ThemeProvider>
      <GifPicker query={query} onPick={onPick} />
    </ThemeProvider>,
  );
  return onPick;
}

describe('GifPicker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows trending GIFs for a blank query', async () => {
    mockedChatApi.getTrendingGifs.mockResolvedValue([GIF]);
    renderPicker('');

    await waitFor(() => expect(screen.getByLabelText('GIF')).toBeTruthy());
    expect(mockedChatApi.getTrendingGifs).toHaveBeenCalled();
    expect(mockedChatApi.searchGifs).not.toHaveBeenCalled();
  });

  it('sends the tapped GIF', async () => {
    mockedChatApi.getTrendingGifs.mockResolvedValue([GIF]);
    const onPick = renderPicker('');

    await waitFor(() => expect(screen.getByLabelText('GIF')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('GIF'));
    expect(onPick).toHaveBeenCalledWith(GIF);
  });

  it('searches once a query is typed, debounced', async () => {
    jest.useFakeTimers();
    mockedChatApi.searchGifs.mockResolvedValue([GIF]);
    renderPicker('cricket');

    // Not yet — still inside the debounce window.
    expect(mockedChatApi.searchGifs).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(mockedChatApi.searchGifs).toHaveBeenCalledWith('cricket');
    jest.useRealTimers();
  });

  it('shows an inline message when the backend has no Giphy key configured', async () => {
    mockedChatApi.getTrendingGifs.mockRejectedValue({
      response: { status: 503, data: { message: 'GIFs are not configured (GIPHY_API_KEY)' } },
    });
    renderPicker('');

    expect(await screen.findByText(/not configured/i)).toBeTruthy();
  });
});
