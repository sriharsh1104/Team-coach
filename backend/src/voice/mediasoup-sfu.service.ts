import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as mediasoup from 'mediasoup';
import {
  AudioLevelObserver,
  Producer,
  Router,
  Worker,
} from 'mediasoup/node/lib/types';

export type VoiceProducerKind = 'audio' | 'video';
export type VoiceProducerSource = 'mic' | 'screen' | 'camera' | 'music';

export interface RoomParticipantProducer {
  producerId: string;
  userId: string;
  userName: string;
  avatarUrl: string | null;
  kind: VoiceProducerKind;
  /** mic = voice; screen/camera = video; music = shared audio file. */
  source: VoiceProducerSource;
  /** Set at produce-time so roster icons don't fall back to "web" on lookup races. */
  platform?: 'mobile' | 'desktop' | 'web';
}

interface RoomState {
  router: Router;
  // Keyed by producerId — lets a newly-joined peer discover who's already talking.
  producers: Map<string, RoomParticipantProducer>;
  // Drives the "who is speaking" highlight on every client — mediasoup
  // measures RTP audio levels server-side so clients don't have to.
  audioLevelObserver: AudioLevelObserver;
  /** Mic producers currently attached to audioLevelObserver (remove only these). */
  observedProducerIds: Set<string>;
}

export type SpeakingListener = (orgId: string, userIds: string[]) => void;

// Opus + VP8/H264 so screen/camera share works with mic audio.
// Keep channels: 2 — browsers advertise stereo Opus; channels: 1 makes
// mediasoup throw "media codec not supported [mimeType:audio/opus]" on web.
// Mobile still encodes mono via producer codecOptions.opusStereo = false.
const MEDIA_CODECS: mediasoup.types.RouterRtpCodecCapability[] = [
  {
    kind: 'audio',
    mimeType: 'audio/opus',
    clockRate: 48000,
    channels: 2,
  },
  {
    kind: 'video',
    mimeType: 'video/VP8',
    clockRate: 90000,
    parameters: {
      'x-google-start-bitrate': 1000,
    },
  },
  {
    kind: 'video',
    mimeType: 'video/H264',
    clockRate: 90000,
    parameters: {
      'packetization-mode': 1,
      'profile-level-id': '42e01f',
      'level-asymmetry-allowed': 1,
    },
  },
];

@Injectable()
export class MediasoupSfuService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediasoupSfuService.name);
  private worker: Worker | null = null;
  private rooms = new Map<string, RoomState>();
  private speakingListeners = new Set<SpeakingListener>();
  private startingWorker: Promise<void> | null = null;
  private shuttingDown = false;
  /** Deferred force-close when sockets say empty but producers linger. */
  private readonly emptyRoomTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    if (!this.isSelfHosted()) return;
    await this.ensureWorker();
    const announcedIp = this.configService.get<string>(
      'MEDIASOUP_ANNOUNCED_IP',
    );
    if (!announcedIp || announcedIp === '127.0.0.1') {
      this.logger.warn(
        'MEDIASOUP_ANNOUNCED_IP is unset/127.0.0.1 — only clients on this same machine will get audio. Set it to the server public IP in production.',
      );
    }
  }

  async onModuleDestroy() {
    this.shuttingDown = true;
    for (const timer of this.emptyRoomTimers.values()) clearTimeout(timer);
    this.emptyRoomTimers.clear();
    try {
      this.worker?.close();
    } catch {
      /* already dead */
    }
    this.worker = null;
    this.rooms.clear();
  }

  isSelfHosted(): boolean {
    // Sacred voice is mediasoup only. Hosted LiveKit Cloud is retired —
    // VOICE_SELF_HOSTED=false must not switch the SFU back to LiveKit.
    return true;
  }

  /** Subscribe to "these users are currently speaking in this org" updates. */
  onSpeaking(listener: SpeakingListener) {
    this.speakingListeners.add(listener);
  }

  private workerAlive(): boolean {
    return !!this.worker && !this.worker.closed;
  }

  /**
   * Create / recreate the mediasoup worker. A dead worker used to leave voice
   * permanently on 503 until a full process restart — after one peer left and
   * the child process died, nobody could join again.
   */
  private async ensureWorker(): Promise<void> {
    if (!this.isSelfHosted() || this.shuttingDown) return;
    if (this.workerAlive()) return;
    if (this.startingWorker) {
      await this.startingWorker;
      return;
    }
    this.startingWorker = this.startWorker().finally(() => {
      this.startingWorker = null;
    });
    await this.startingWorker;
  }

  private async startWorker(): Promise<void> {
    // Drop stale room refs — their routers died with the old worker.
    this.rooms.clear();
    this.worker = null;
    try {
      const worker = await mediasoup.createWorker({
        rtcMinPort: Number(
          this.configService.get('MEDIASOUP_MIN_PORT', '40000'),
        ),
        rtcMaxPort: Number(
          this.configService.get('MEDIASOUP_MAX_PORT', '40200'),
        ),
      });
      worker.on('died', () => {
        this.logger.error(
          'mediasoup worker died — clearing rooms and restarting worker',
        );
        this.rooms.clear();
        this.worker = null;
        if (!this.shuttingDown) {
          void this.ensureWorker().catch((err) => {
            this.logger.error(
              `mediasoup worker restart failed: ${(err as Error).message}`,
            );
          });
        }
      });
      this.worker = worker;
      this.logger.log('mediasoup worker started');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `mediasoup worker did not start (${message}). Voice stays off until the worker binary is installed.`,
      );
      this.worker = null;
    }
  }

  async getOrCreateRoom(orgId: string): Promise<RoomState> {
    await this.ensureWorker();
    if (!this.workerAlive() || !this.worker) {
      throw new ServiceUnavailableException('Voice worker is not running');
    }
    let room = this.rooms.get(orgId);
    if (!room) {
      const router = await this.worker.createRouter({
        mediaCodecs: MEDIA_CODECS,
      });
      const audioLevelObserver = await router.createAudioLevelObserver({
        maxEntries: 8,
        threshold: -55,
        interval: 400,
      });
      room = {
        router,
        producers: new Map(),
        audioLevelObserver,
        observedProducerIds: new Set(),
      };
      this.rooms.set(orgId, room);

      const current = room;
      audioLevelObserver.on('volumes', (volumes) => {
        const userIds = new Set<string>();
        for (const { producer } of volumes) {
          const owner = current.producers.get(producer.id);
          if (owner) userIds.add(owner.userId);
        }
        this.emitSpeaking(orgId, [...userIds]);
      });
      audioLevelObserver.on('silence', () => this.emitSpeaking(orgId, []));
    }
    return room;
  }

  /**
   * Drops the router once nobody is left so a long-running server doesn't
   * accumulate them. `livePeerCount` must be *other* still-authenticated
   * sockets (exclude the disconnecting client) — counting the leaver made
   * empty rooms stick around; under-counting closed the router under peers
   * still in the call.
   */
  closeRoomIfEmpty(orgId: string, livePeerCount: number) {
    const room = this.rooms.get(orgId);
    if (!room) return;
    if (livePeerCount > 0) {
      const pending = this.emptyRoomTimers.get(orgId);
      if (pending) {
        clearTimeout(pending);
        this.emptyRoomTimers.delete(orgId);
      }
      return;
    }
    if (room.producers.size > 0) {
      // Brief leave race: another peer may still have media registered while
      // socket.io already reports 0. Keep the router briefly, then force-close
      // so a stuck producer map cannot pin a mediasoup router forever.
      this.logger.warn(
        `closeRoomIfEmpty(${orgId}): 0 live sockets but ${room.producers.size} producer(s) — rechecking shortly`,
      );
      if (!this.emptyRoomTimers.has(orgId)) {
        const timer = setTimeout(() => {
          this.emptyRoomTimers.delete(orgId);
          const still = this.rooms.get(orgId);
          if (!still) return;
          this.logger.warn(
            `forceCloseRoom(${orgId}): empty-socket producer leak cleanup`,
          );
          this.forceCloseRoom(orgId);
        }, 5_000);
        timer.unref?.();
        this.emptyRoomTimers.set(orgId, timer);
      }
      return;
    }
    this.forceCloseRoom(orgId);
  }

  /**
   * Tear down a voice SFU room unconditionally (game room destroyed, zombie
   * cleanup). Safe if the room is already gone.
   */
  forceCloseRoom(roomKey: string) {
    const pending = this.emptyRoomTimers.get(roomKey);
    if (pending) {
      clearTimeout(pending);
      this.emptyRoomTimers.delete(roomKey);
    }
    const room = this.rooms.get(roomKey);
    if (!room) return;
    room.producers.clear();
    room.observedProducerIds.clear();
    try {
      // router.close() cascades to transports / observers — don't close the
      // observer first (that ordering has crashed workers in the wild).
      if (room.router && !room.router.closed) room.router.close();
    } catch (err) {
      this.logger.warn(
        `forceCloseRoom(${roomKey}) router.close failed: ${(err as Error).message}`,
      );
    }
    this.rooms.delete(roomKey);
  }

  async createWebRtcTransport(orgId: string) {
    const room = await this.getOrCreateRoom(orgId);
    const announcedIp = this.configService.get<string>(
      'MEDIASOUP_ANNOUNCED_IP',
      '127.0.0.1',
    );

    const transport = await room.router.createWebRtcTransport({
      listenIps: [{ ip: '0.0.0.0', announcedIp }],
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
    });

    return transport;
  }

  async registerProducer(
    orgId: string,
    producer: Producer,
    entry: RoomParticipantProducer,
  ) {
    const room = this.rooms.get(orgId);
    if (!room) return;
    room.producers.set(entry.producerId, entry);
    // Speaking highlight is mic-only — never attach video or shared music.
    if (entry.kind !== 'audio' || entry.source !== 'mic') return;
    try {
      await room.audioLevelObserver.addProducer({ producerId: producer.id });
      room.observedProducerIds.add(producer.id);
    } catch (err) {
      // Non-fatal: speaking highlight just won't light up for this producer.
      this.logger.warn(
        `audioLevelObserver.addProducer failed: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Drop a producer from room bookkeeping. `removeProducer` is async — the old
   * sync try/catch never caught "Producer not found" rejections, which crashed
   * the whole Nest process on leave (server unavailable for everyone).
   */
  unregisterProducer(orgId: string, producerId: string) {
    const room = this.rooms.get(orgId);
    if (!room) return;
    room.producers.delete(producerId);
    if (!room.observedProducerIds.delete(producerId)) return;
    if (room.audioLevelObserver.closed) return;
    void room.audioLevelObserver
      .removeProducer({ producerId })
      .catch((err) => {
        // Transport/producer often closes first and mediasoup auto-detaches —
        // "Producer not found" is expected on leave races.
        this.logger.debug(
          `audioLevelObserver.removeProducer(${producerId}): ${(err as Error).message}`,
        );
      });
  }

  listProducers(orgId: string): RoomParticipantProducer[] {
    return [...(this.rooms.get(orgId)?.producers.values() ?? [])];
  }

  /**
   * Distinct people currently producing media in this room — i.e. "is voice
   * actually live here right now", without joining it yourself. A room with
   * no live participants is removed from `rooms` entirely (closeRoomIfEmpty
   * above), so a missing entry and a zero count mean the same thing.
   */
  roomVoiceParticipantCount(roomKey: string): number {
    const room = this.rooms.get(roomKey);
    if (!room) return 0;
    return new Set([...room.producers.values()].map((p) => p.userId)).size;
  }

  private emitSpeaking(orgId: string, userIds: string[]) {
    for (const listener of this.speakingListeners) {
      try {
        listener(orgId, userIds);
      } catch (err) {
        this.logger.warn(`speaking listener threw: ${(err as Error).message}`);
      }
    }
  }
}
