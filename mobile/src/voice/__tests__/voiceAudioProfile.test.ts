jest.mock('../../media/liveStreamer', () => ({
  isLiveStreaming: jest.fn(() => false),
}));

import { AndroidAudioTypePresets } from '@livekit/react-native';
import { isLiveStreaming } from '../../media/liveStreamer';
import {
  androidVoiceAudioConfig,
  callAudioTypeOptions,
} from '../voiceAudioProfile';

const mockedIsLiveStreaming = isLiveStreaming as jest.MockedFunction<
  typeof isLiveStreaming
>;

describe('voiceAudioProfile', () => {
  beforeEach(() => {
    mockedIsLiveStreaming.mockReturnValue(false);
  });

  it('uses media (not communication) so OEM dialer UI does not steal Join', () => {
    expect(callAudioTypeOptions()).toEqual(AndroidAudioTypePresets.media);
    expect(callAudioTypeOptions().audioStreamType).toBe('music');
    expect(callAudioTypeOptions().audioMode).toBe('normal');
  });

  it('stays on media even while Go Live is capturing', () => {
    mockedIsLiveStreaming.mockReturnValue(true);
    expect(callAudioTypeOptions()).toEqual(AndroidAudioTypePresets.media);
  });

  it('ships the same preferredOutputList for hosted and self-hosted Join', () => {
    expect(androidVoiceAudioConfig()).toEqual({
      preferredOutputList: ['speaker', 'bluetooth', 'headset', 'earpiece'],
      audioTypeOptions: AndroidAudioTypePresets.media,
    });
  });
});
