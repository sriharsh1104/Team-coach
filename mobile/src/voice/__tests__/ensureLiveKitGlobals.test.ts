import { ensureLiveKitGlobals } from '../ensureLiveKitGlobals';

describe('ensureLiveKitGlobals', () => {
  it('registers LiveKit WebRTC globals for self-hosted and game voice', () => {
    const { registerGlobals } = require('@livekit/react-native') as {
      registerGlobals: jest.Mock;
    };
    registerGlobals.mockClear();
    ensureLiveKitGlobals();
    expect(registerGlobals).toHaveBeenCalled();
  });
});
