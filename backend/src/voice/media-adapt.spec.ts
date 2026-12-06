import {
  INCOMING_BITRATE_GOOD,
  INCOMING_BITRATE_WEAK,
  ScoreAdaptState,
  averageProducerScore,
  decideScoreAdapt,
} from './media-adapt';

describe('media-adapt', () => {
  it('averages producer scores', () => {
    expect(averageProducerScore([{ score: 10 }, { score: 8 }])).toBe(9);
    expect(averageProducerScore([])).toBe(10);
  });

  it('needs a weak streak before capping bitrate', () => {
    let state: ScoreAdaptState = {
      weakStreak: 0,
      goodStreak: 0,
      currentlyWeak: false,
    };
    let next = decideScoreAdapt(2, state);
    expect(next.currentlyWeak).toBe(false);
    expect(next.incomingBitrate).toBe(INCOMING_BITRATE_GOOD);
    state = next;
    next = decideScoreAdapt(2, state);
    expect(next.enteredWeak).toBe(true);
    expect(next.currentlyWeak).toBe(true);
    expect(next.incomingBitrate).toBe(INCOMING_BITRATE_WEAK);
  });

  it('needs a good streak before recovering', () => {
    let state: ScoreAdaptState = {
      weakStreak: 0,
      goodStreak: 0,
      currentlyWeak: true,
    };
    for (let i = 0; i < 2; i++) {
      const next = decideScoreAdapt(10, state);
      expect(next.currentlyWeak).toBe(true);
      state = next;
    }
    const recovered = decideScoreAdapt(10, state);
    expect(recovered.recovered).toBe(true);
    expect(recovered.currentlyWeak).toBe(false);
    expect(recovered.incomingBitrate).toBe(INCOMING_BITRATE_GOOD);
  });
});
