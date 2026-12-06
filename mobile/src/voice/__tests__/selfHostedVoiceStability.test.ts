import {
  GOOD_STREAK_TO_RECOVER,
  SELF_HOSTED_BITRATE_GOOD,
  SELF_HOSTED_BITRATE_WEAK,
  STABLE_MIC_PRODUCE,
  WEAK_STREAK_TO_ADAPT,
  applySelfHostedMicBitrate,
  bitrateForSelfHostedQuality,
  decideUplinkAdapt,
  deltaLossRate,
  qualityFromLossAndRtt,
} from '../selfHostedVoiceStability';

describe('selfHostedVoiceStability', () => {
  it('publishes mono speech with FEC and no DTX', () => {
    expect(STABLE_MIC_PRODUCE.codecOptions.opusStereo).toBe(false);
    expect(STABLE_MIC_PRODUCE.codecOptions.opusFec).toBe(true);
    expect(STABLE_MIC_PRODUCE.codecOptions.opusDtx).toBe(false);
    expect(STABLE_MIC_PRODUCE.codecOptions.opusMaxAverageBitrate).toBe(
      SELF_HOSTED_BITRATE_GOOD,
    );
    expect(STABLE_MIC_PRODUCE.encodings[0]?.maxBitrate).toBe(
      SELF_HOSTED_BITRATE_GOOD,
    );
  });

  it('maps quality to speech vs telephone bitrate', () => {
    expect(bitrateForSelfHostedQuality('poor')).toBe(SELF_HOSTED_BITRATE_WEAK);
    expect(bitrateForSelfHostedQuality('lost')).toBe(SELF_HOSTED_BITRATE_WEAK);
    expect(bitrateForSelfHostedQuality('good')).toBe(SELF_HOSTED_BITRATE_GOOD);
    expect(bitrateForSelfHostedQuality('excellent')).toBe(
      SELF_HOSTED_BITRATE_GOOD,
    );
  });

  it('classifies loss and RTT like mid-range cellular', () => {
    expect(qualityFromLossAndRtt(0, 0.05)).toBe('excellent');
    expect(qualityFromLossAndRtt(0.04, null)).toBe('good');
    expect(qualityFromLossAndRtt(0.1, null)).toBe('poor');
    expect(qualityFromLossAndRtt(0.3, null)).toBe('lost');
    expect(qualityFromLossAndRtt(0, 0.5)).toBe('poor');
  });

  it('computes delta loss between cumulative snapshots', () => {
    expect(deltaLossRate(null, 100, 5)).toBeNull();
    expect(deltaLossRate({ packets: 100, lost: 0 }, 200, 10)).toBeCloseTo(
      10 / 110,
    );
  });

  it('needs a weak streak before dropping bitrate / video', () => {
    let state = {
      weakStreak: 0,
      goodStreak: 0,
      currentlyWeak: false,
    };
    for (let i = 0; i < WEAK_STREAK_TO_ADAPT - 1; i += 1) {
      const next = decideUplinkAdapt({
        quality: 'poor',
        ...state,
      });
      state = {
        weakStreak: next.weakStreak,
        goodStreak: next.goodStreak,
        currentlyWeak: next.currentlyWeak,
      };
      expect(next.decision.enteredWeak).toBe(false);
      expect(next.decision.bitrate).toBe(SELF_HOSTED_BITRATE_GOOD);
    }
    const tripped = decideUplinkAdapt({ quality: 'poor', ...state });
    expect(tripped.currentlyWeak).toBe(true);
    expect(tripped.decision.enteredWeak).toBe(true);
    expect(tripped.decision.bitrate).toBe(SELF_HOSTED_BITRATE_WEAK);
  });

  it('needs a good streak before recovering bitrate', () => {
    let state = {
      weakStreak: WEAK_STREAK_TO_ADAPT,
      goodStreak: 0,
      currentlyWeak: true,
    };
    for (let i = 0; i < GOOD_STREAK_TO_RECOVER - 1; i += 1) {
      const next = decideUplinkAdapt({
        quality: 'excellent',
        ...state,
      });
      state = {
        weakStreak: next.weakStreak,
        goodStreak: next.goodStreak,
        currentlyWeak: next.currentlyWeak,
      };
      expect(next.currentlyWeak).toBe(true);
      expect(next.decision.bitrate).toBe(SELF_HOSTED_BITRATE_WEAK);
    }
    const recovered = decideUplinkAdapt({ quality: 'excellent', ...state });
    expect(recovered.currentlyWeak).toBe(false);
    expect(recovered.decision.bitrate).toBe(SELF_HOSTED_BITRATE_GOOD);
  });

  it('applies maxBitrate on the mediasoup producer', async () => {
    const setRtpEncodingParameters = jest.fn().mockResolvedValue(undefined);
    const ok = await applySelfHostedMicBitrate(
      { closed: false, setRtpEncodingParameters },
      SELF_HOSTED_BITRATE_WEAK,
    );
    expect(ok).toBe(true);
    expect(setRtpEncodingParameters).toHaveBeenCalledWith({
      maxBitrate: SELF_HOSTED_BITRATE_WEAK,
    });
  });
});
