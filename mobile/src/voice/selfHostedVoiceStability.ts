import type { ConnectionQualityLevel } from './types';

/** Speech bitrate when the uplink is healthy enough (~LiveKit speech preset). */
export const SELF_HOSTED_BITRATE_GOOD = 24_000;
/** Telephone bitrate when loss/RTT say the uplink is shredding packets. */
export const SELF_HOSTED_BITRATE_WEAK = 12_000;

/**
 * mediasoup mic produce defaults for cellular / mid-range Android:
 * mono + FEC, no DTX (DTX was rumbling mid-words on some devices),
 * speech-sized average bitrate.
 */
export const STABLE_MIC_PRODUCE = {
  encodings: [{ maxBitrate: SELF_HOSTED_BITRATE_GOOD }],
  codecOptions: {
    opusStereo: false,
    opusFec: true,
    opusDtx: false,
    opusMaxAverageBitrate: SELF_HOSTED_BITRATE_GOOD,
  },
} as const;

/** How often we poll WebRTC stats while in a self-hosted call. */
export const SELF_HOSTED_STATS_INTERVAL_MS = 2_000;

/** Consecutive weak samples before we drop bitrate / kill video. */
export const WEAK_STREAK_TO_ADAPT = 2;
/** Consecutive good samples before we raise bitrate again. */
export const GOOD_STREAK_TO_RECOVER = 3;

export function bitrateForSelfHostedQuality(
  quality: ConnectionQualityLevel,
): number {
  switch (quality) {
    case 'poor':
    case 'lost':
      return SELF_HOSTED_BITRATE_WEAK;
    default:
      return SELF_HOSTED_BITRATE_GOOD;
  }
}

export function isWeakQuality(quality: ConnectionQualityLevel): boolean {
  return quality === 'poor' || quality === 'lost';
}

/**
 * Map packet-loss fraction (+ optional RTT seconds) to Discord-ish bars.
 * Thresholds tuned for talk-over-4G, not LAN videoconferencing.
 */
export function qualityFromLossAndRtt(
  lossRate: number,
  rttSec?: number | null,
): ConnectionQualityLevel {
  const loss = Number.isFinite(lossRate) ? Math.max(0, lossRate) : 0;
  const rtt = rttSec != null && Number.isFinite(rttSec) ? rttSec : null;
  if (loss >= 0.25) return 'lost';
  if (loss >= 0.08 || (rtt != null && rtt > 0.45)) return 'poor';
  if (loss >= 0.03 || (rtt != null && rtt > 0.22)) return 'good';
  if (loss > 0 || (rtt != null && rtt > 0.12)) return 'good';
  return 'excellent';
}

type OutboundSnapshot = {
  packetsSent: number;
  /** From remote-inbound-rtp when available. */
  packetsLost: number;
  roundTripTime?: number;
};

type InboundSnapshot = {
  packetsReceived: number;
  packetsLost: number;
};

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/**
 * Read uplink health from a mic Producer's RTCStatsReport.
 * Prefers remote-inbound-rtp (receiver-reported loss + RTT); falls back to
 * outbound-rtp counters when the remote report is missing (some RN builds).
 */
export function readOutboundMicStats(
  report: RTCStatsReport,
): OutboundSnapshot | null {
  let outbound: OutboundSnapshot | null = null;
  let remote: OutboundSnapshot | null = null;

  report.forEach((stat) => {
    const row = stat as Record<string, unknown>;
    const type = row.type;
    if (type === 'outbound-rtp' && row.kind === 'audio') {
      const packetsSent = asNumber(row.packetsSent) ?? 0;
      outbound = {
        packetsSent,
        packetsLost: asNumber(row.packetsLost) ?? 0,
        roundTripTime: asNumber(row.roundTripTime),
      };
    }
    if (type === 'remote-inbound-rtp' && (row.kind === 'audio' || row.mediaType === 'audio')) {
      remote = {
        packetsSent: asNumber(row.packetsReceived) ?? asNumber(row.packetsSent) ?? 0,
        packetsLost: asNumber(row.packetsLost) ?? 0,
        roundTripTime: asNumber(row.roundTripTime),
      };
    }
  });

  if (remote) {
    return {
      packetsSent: Math.max(remote.packetsSent, outbound?.packetsSent ?? 0),
      packetsLost: remote.packetsLost,
      roundTripTime: remote.roundTripTime ?? outbound?.roundTripTime,
    };
  }
  return outbound;
}

/** Inbound audio health for one mediasoup Consumer. */
export function readInboundAudioStats(
  report: RTCStatsReport,
): InboundSnapshot | null {
  let best: InboundSnapshot | null = null;
  report.forEach((stat) => {
    const row = stat as Record<string, unknown>;
    if (row.type !== 'inbound-rtp') return;
    if (row.kind !== 'audio' && row.mediaType !== 'audio') return;
    const packetsReceived = asNumber(row.packetsReceived) ?? 0;
    const packetsLost = asNumber(row.packetsLost) ?? 0;
    if (!best || packetsReceived >= best.packetsReceived) {
      best = { packetsReceived, packetsLost };
    }
  });
  return best;
}

/** Delta loss rate between two cumulative snapshots (0..1). */
export function deltaLossRate(
  prev: { packets: number; lost: number } | null,
  nextPackets: number,
  nextLost: number,
): number | null {
  if (!prev) return null;
  const dPackets = nextPackets - prev.packets;
  const dLost = nextLost - prev.lost;
  if (dPackets <= 0 && dLost <= 0) return null;
  const denom = Math.max(1, dPackets + Math.max(0, dLost));
  return Math.max(0, dLost) / denom;
}

export type UplinkAdaptDecision = {
  quality: ConnectionQualityLevel;
  bitrate: number;
  /** True when we just crossed into a weak streak (hint / toast once). */
  enteredWeak: boolean;
};

/**
 * Hysteresis around weak/good so a single bad 2s sample doesn't thrash bitrate.
 * Video is never force-stopped — UI warns; user turns camera/screen off.
 */
export function decideUplinkAdapt(opts: {
  quality: ConnectionQualityLevel;
  weakStreak: number;
  goodStreak: number;
  currentlyWeak: boolean;
}): {
  weakStreak: number;
  goodStreak: number;
  currentlyWeak: boolean;
  decision: UplinkAdaptDecision;
} {
  const weakNow = isWeakQuality(opts.quality);
  let weakStreak = weakNow ? opts.weakStreak + 1 : 0;
  let goodStreak = weakNow ? 0 : opts.goodStreak + 1;
  let currentlyWeak = opts.currentlyWeak;
  let enteredWeak = false;

  if (!currentlyWeak && weakStreak >= WEAK_STREAK_TO_ADAPT) {
    currentlyWeak = true;
    enteredWeak = true;
  } else if (currentlyWeak && goodStreak >= GOOD_STREAK_TO_RECOVER) {
    currentlyWeak = false;
  }

  const bitrate = currentlyWeak
    ? SELF_HOSTED_BITRATE_WEAK
    : SELF_HOSTED_BITRATE_GOOD;

  return {
    weakStreak,
    goodStreak,
    currentlyWeak,
    decision: {
      quality: currentlyWeak
        ? opts.quality === 'lost'
          ? 'lost'
          : 'poor'
        : opts.quality === 'excellent'
          ? 'excellent'
          : 'good',
      bitrate,
      enteredWeak,
    },
  };
}

/** Apply maxBitrate on a mediasoup Producer (mic). */
export async function applySelfHostedMicBitrate(
  producer: {
    closed: boolean;
    setRtpEncodingParameters: (p: { maxBitrate?: number }) => Promise<void>;
  } | null,
  maxBitrate: number,
): Promise<boolean> {
  if (!producer || producer.closed) return false;
  try {
    await producer.setRtpEncodingParameters({ maxBitrate });
    return true;
  } catch (err) {
    console.warn('self-hosted mic bitrate adapt failed:', err);
    return false;
  }
}
