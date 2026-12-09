import { ConfigService } from '@nestjs/config';
import { MediasoupSfuService } from './mediasoup-sfu.service';

// Only roomVoiceParticipantCount is exercised here — everything else needs a
// real mediasoup worker/router (OnModuleInit), which these pure unit tests
// deliberately never start. Seeding `rooms` directly keeps this test
// independent of that native module.
describe('MediasoupSfuService.roomVoiceParticipantCount', () => {
  function build() {
    return new MediasoupSfuService({ get: jest.fn() } as unknown as ConfigService);
  }

  function seedRoom(
    service: MediasoupSfuService,
    roomKey: string,
    producers: Array<{ producerId: string; userId: string }>,
  ) {
    const map = new Map(
      producers.map((p) => [
        p.producerId,
        { ...p, userName: p.userId, avatarUrl: null, kind: 'audio', source: 'mic' },
      ]),
    );
    (service as unknown as { rooms: Map<string, unknown> }).rooms.set(roomKey, {
      producers: map,
    });
  }

  it('is 0 for a room that was never created', () => {
    const service = build();
    expect(service.roomVoiceParticipantCount('game:unknown')).toBe(0);
  });

  it('counts distinct people, not distinct producers (mic + camera from the same user)', () => {
    const service = build();
    seedRoom(service, 'game:r1', [
      { producerId: 'p1', userId: 'u1' },
      { producerId: 'p2', userId: 'u1' }, // u1's camera, same person
      { producerId: 'p3', userId: 'u2' },
    ]);
    expect(service.roomVoiceParticipantCount('game:r1')).toBe(2);
  });

  it('is 0 once the room has no producers left', () => {
    const service = build();
    seedRoom(service, 'game:r1', []);
    expect(service.roomVoiceParticipantCount('game:r1')).toBe(0);
  });

  it('forceCloseRoom drops a stuck game voice entry without a live router', () => {
    const service = build();
    seedRoom(service, 'game:stuck', [
      { producerId: 'p1', userId: 'u1' },
    ]);
    // Incomplete seed (no router) — forceClose must not throw on destroy paths.
    (service as unknown as { rooms: Map<string, { router?: { closed: boolean; close: () => void }; producers: Map<string, unknown>; observedProducerIds: Set<string> }> }).rooms.set(
      'game:stuck',
      {
        producers: new Map([['p1', { producerId: 'p1', userId: 'u1' }]]),
        observedProducerIds: new Set(['p1']),
        router: { closed: true, close: () => undefined },
      },
    );
    expect(() => service.forceCloseRoom('game:stuck')).not.toThrow();
    expect(service.roomVoiceParticipantCount('game:stuck')).toBe(0);
  });
});
