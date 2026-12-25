import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import { isScreenRecording } from '../media/screenRecorder';
import {
  addLiveErrorListener,
  addLiveFaceCamListener,
  addLiveMutedListener,
  addLivePausedListener,
  addLiveStartedListener,
  addLiveStoppedListener,
  isLiveFaceCam,
  isLiveMuted,
  isLivePaused,
  isLiveStreaming,
  pauseLiveStream,
  resumeLiveStream,
  setLiveFaceCam,
  setLiveMuted,
  startLiveStream,
  stopLiveStream,
} from '../media/liveStreamer';
import { isVoiceCallActive } from '../voice/voiceAudioProfile';
import { isVoiceScreenSharing } from '../voice/voiceScreenShareGate';
import { emitToast } from '../ui/toastBus';
import { confirmAsync } from '../ui/confirmAsync';
import { endLiveSession, startLiveSession } from '../api/live';

export type LiveStartOpts = {
  /** One to three RTMP destinations — same screen goes to all of them. */
  destinations: Array<{ rtmpUrl: string; streamKey: string; label?: string }>;
  /** Platform ids for stats (youtube / twitch / kick), same order as destinations when possible. */
  platforms?: string[];
  title?: string;
  bannerUri?: string | null;
  /** YouTube watch/live URL or video id — pulls public Live Chat onto overlay. */
  youtubeLiveUrl?: string | null;
  /** Encode resolution — 720p (default) or 1080p. */
  quality?: '720' | '1080' | null;
};

type LiveCtx = {
  live: boolean;
  paused: boolean;
  /** Mic + game audio silenced, without dropping the video like pause does. */
  muted: boolean;
  /** Front-camera PiP on the stream (default off). */
  faceCam: boolean;
  elapsedSec: number;
  starting: boolean;
  title: string;
  bannerUri: string | null;
  youtubeLiveUrl: string | null;
  startLive: (opts: LiveStartOpts) => Promise<boolean>;
  /** Stops without asking — used after confirm or from the native bubble dialog. */
  stopLive: () => Promise<void>;
  /** Asks "Do you want to end live?" then stops on Yes. */
  requestEndLive: () => Promise<void>;
  pauseLive: () => Promise<void>;
  resumeLive: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleFaceCam: () => Promise<void>;
};

const LiveContext = createContext<LiveCtx>({
  live: false,
  paused: false,
  muted: false,
  faceCam: false,
  elapsedSec: 0,
  starting: false,
  title: '',
  bannerUri: null,
  youtubeLiveUrl: null,
  startLive: async () => false,
  stopLive: async () => undefined,
  requestEndLive: async () => undefined,
  pauseLive: async () => undefined,
  resumeLive: async () => undefined,
  toggleMute: async () => undefined,
  toggleFaceCam: async () => undefined,
});

export function LiveProvider({ children }: { children: React.ReactNode }) {
  const [live, setLive] = useState(() => isLiveStreaming());
  const [paused, setPaused] = useState(() => isLivePaused());
  const [muted, setMuted] = useState(() => isLiveMuted());
  const [faceCam, setFaceCam] = useState(() => isLiveFaceCam());
  const [starting, setStarting] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [title, setTitle] = useState('');
  const [bannerUri, setBannerUri] = useState<string | null>(null);
  const [youtubeLiveUrl, setYoutubeLiveUrl] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startEpochRef = useRef(0);
  const pausedAccumRef = useRef(0);
  const pauseStartedRef = useRef<number | null>(null);
  /** Backend LiveSession id for the Content Creator stats record — separate
   * from the RTMP broadcast; null until startLiveSession resolves. */
  const liveSessionIdRef = useRef<string | null>(null);
  /** Platforms for the in-flight start — read when native onStarted fires. */
  const pendingPlatformsRef = useRef<string[]>([]);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const tickElapsed = useCallback(() => {
    if (!startEpochRef.current) return;
    const pauseExtra =
      pauseStartedRef.current != null
        ? Date.now() - pauseStartedRef.current
        : 0;
    const runningMs =
      Date.now() - startEpochRef.current - pausedAccumRef.current - pauseExtra;
    setElapsedSec(Math.max(0, Math.floor(runningMs / 1000)));
  }, []);

  const ensureTimerRunning = useCallback(() => {
    if (timerRef.current) return;
    timerRef.current = setInterval(tickElapsed, 1000);
    tickElapsed();
  }, [tickElapsed]);

  const beginTimer = useCallback(() => {
    clearTimer();
    startEpochRef.current = Date.now();
    pausedAccumRef.current = 0;
    pauseStartedRef.current = null;
    setElapsedSec(0);
    ensureTimerRunning();
  }, [clearTimer, ensureTimerRunning]);

  useEffect(() => {
    const unsubStart = addLiveStartedListener(() => {
      setLive(true);
      setPaused(false);
      setMuted(false);
      setFaceCam(false);
      setStarting(false);
      beginTimer();
      const platforms = pendingPlatformsRef.current;
      pendingPlatformsRef.current = [];
      // Fire-and-forget: a Content Creator usage record, never a gate on
      // actually streaming.
      startLiveSession(platforms)
        .then((res) => {
          liveSessionIdRef.current = res.id;
        })
        .catch(() => {});
    });
    const unsubStop = addLiveStoppedListener((error) => {
      setLive(false);
      setPaused(false);
      setMuted(false);
      setFaceCam(false);
      setStarting(false);
      clearTimer();
      startEpochRef.current = 0;
      setElapsedSec(0);
      setTitle('');
      setBannerUri(null);
      setYoutubeLiveUrl(null);
      pendingPlatformsRef.current = [];
      if (error) emitToast(error);
      if (liveSessionIdRef.current) {
        const id = liveSessionIdRef.current;
        liveSessionIdRef.current = null;
        void endLiveSession(id).catch(() => {});
      }
    });
    const unsubErr = addLiveErrorListener((message) => {
      setStarting(false);
      emitToast(message);
    });
    const unsubMute = addLiveMutedListener((isMuted) => {
      setMuted(isMuted);
    });
    const unsubFace = addLiveFaceCamListener((enabled) => {
      setFaceCam(enabled);
    });
    const unsubPause = addLivePausedListener((isPaused) => {
      setPaused(isPaused);
      if (isPaused) {
        pauseStartedRef.current = Date.now();
      } else if (pauseStartedRef.current != null) {
        pausedAccumRef.current += Date.now() - pauseStartedRef.current;
        pauseStartedRef.current = null;
      }
      tickElapsed();
    });
    return () => {
      unsubStart();
      unsubStop();
      unsubErr();
      unsubMute();
      unsubFace();
      unsubPause();
      clearTimer();
    };
  }, [beginTimer, clearTimer, tickElapsed]);

  // Resync if the user killed the notification while backgrounded.
  // Also restart the JS timer — Android throttles intervals in the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const still = isLiveStreaming();
      setLive(still);
      setPaused(still && isLivePaused());
      setMuted(still && isLiveMuted());
      setFaceCam(still && isLiveFaceCam());
      if (!still) {
        clearTimer();
        startEpochRef.current = 0;
        setElapsedSec(0);
        setStarting(false);
        setTitle('');
        setBannerUri(null);
        setYoutubeLiveUrl(null);
        // The native stop/error event can be missed while backgrounded —
        // close out the usage record here too so it never sits "live" forever.
        if (liveSessionIdRef.current) {
          const id = liveSessionIdRef.current;
          liveSessionIdRef.current = null;
          void endLiveSession(id).catch(() => {});
        }
      } else if (startEpochRef.current) {
        ensureTimerRunning();
      }
    });
    return () => sub.remove();
  }, [clearTimer, ensureTimerRunning]);

  const startLive = useCallback(
    async (opts: LiveStartOpts) => {
      if (Platform.OS !== 'android') {
        emitToast('Go Live is only on Android');
        return false;
      }
      if (isScreenRecording()) {
        emitToast('Stop screen recording before going live');
        return false;
      }
      if (isVoiceScreenSharing()) {
        emitToast('Stop voice screen share before going live');
        return false;
      }
      if (isLiveStreaming() || starting) return true;
      setStarting(true);
      setTitle((opts.title ?? '').trim());
      setBannerUri(opts.bannerUri?.trim() || null);
      setYoutubeLiveUrl(opts.youtubeLiveUrl?.trim() || null);
      pendingPlatformsRef.current = (opts.platforms ?? [])
        .map((p) => String(p).trim().toLowerCase())
        .filter(Boolean);
      try {
        const result = await startLiveStream({
          destinations: opts.destinations,
          // Native keeps it so pause can paint it over the captured game.
          bannerUri: opts.bannerUri ?? null,
          quality: opts.quality === '1080' ? '1080' : '720',
        });
        if (result === 'unsupported') {
          setStarting(false);
          pendingPlatformsRef.current = [];
          emitToast('Go Live is only on Android');
          return false;
        }
        if (result === 'unavailable') {
          setStarting(false);
          pendingPlatformsRef.current = [];
          emitToast('Rebuild the Android app to enable Go Live');
          return false;
        }
        if (isLiveStreaming()) {
          setLive(true);
          setStarting(false);
          if (!timerRef.current) beginTimer();
        }
        // A call already playing is locked to Android's voice-call audio
        // path, which the platform refuses to let the broadcast capture.
        // Rejoining builds it as media audio, which does reach viewers.
        if (isVoiceCallActive()) {
          emitToast('Rejoin the voice call so your friends are heard on stream');
        }
        return true;
      } catch (err: any) {
        setStarting(false);
        pendingPlatformsRef.current = [];
        emitToast(err?.message || 'Could not start live');
        return false;
      }
    },
    [beginTimer, starting],
  );

  const stopLive = useCallback(async () => {
    try {
      await stopLiveStream();
    } catch {
      emitToast('Could not stop live');
    }
    // UI resets in onStopped; keep the timer until native confirms so the
    // chip doesn't flash 00:00:00 while the stream is still tearing down.
  }, []);

  const requestEndLive = useCallback(async () => {
    if (!live && !isLiveStreaming()) return;
    const ok = await confirmAsync(
      'End Live?',
      'Do you want to end live?',
      'Yes',
      'No',
      true,
    );
    if (!ok) return;
    await stopLive();
  }, [live, stopLive]);

  const pauseLive = useCallback(async () => {
    try {
      await pauseLiveStream();
      setPaused(true);
      if (pauseStartedRef.current == null) pauseStartedRef.current = Date.now();
    } catch {
      emitToast('Could not pause live');
    }
  }, []);

  const toggleMute = useCallback(async () => {
    const next = !muted;
    // Optimistic: the native onMuted event confirms (or corrects) it.
    setMuted(next);
    try {
      await setLiveMuted(next);
    } catch {
      setMuted(!next);
      emitToast('Could not change the stream mic');
    }
  }, [muted]);

  const toggleFaceCam = useCallback(async () => {
    const next = !faceCam;
    setFaceCam(next);
    try {
      await setLiveFaceCam(next);
    } catch {
      setFaceCam(!next);
      emitToast('Could not toggle face camera');
    }
  }, [faceCam]);

  const resumeLive = useCallback(async () => {
    try {
      await resumeLiveStream();
      if (pauseStartedRef.current != null) {
        pausedAccumRef.current += Date.now() - pauseStartedRef.current;
        pauseStartedRef.current = null;
      }
      setPaused(false);
      tickElapsed();
    } catch {
      emitToast('Could not resume live');
    }
  }, [tickElapsed]);

  return (
    <LiveContext.Provider
      value={{
        live,
        paused,
        muted,
        faceCam,
        elapsedSec,
        starting,
        title,
        bannerUri,
        youtubeLiveUrl,
        startLive,
        stopLive,
        requestEndLive,
        pauseLive,
        resumeLive,
        toggleMute,
        toggleFaceCam,
      }}
    >
      {children}
    </LiveContext.Provider>
  );
}

export function useLive() {
  return useContext(LiveContext);
}
