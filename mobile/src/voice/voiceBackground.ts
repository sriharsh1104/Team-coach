import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type VoiceNotificationAction = 'mute' | 'deafen' | 'leave';

export type VoiceBackgroundRoom = 'team' | 'guild' | 'organization' | 'direct' | 'game';

type NativeVoiceService = {
  startVoiceService?: (
    title: string,
    text: string,
    muted: boolean,
    deafened: boolean,
    room: string,
    gameRoomId: string,
    peerId: string,
    call: { connectedAtMs: number; peerName: string },
  ) => boolean;
  stopVoiceService?: () => boolean;
  addListener?: (
    event: 'onVoiceAction',
    listener: (event: { action: VoiceNotificationAction }) => void,
  ) => { remove: () => void };
};

function loadNative(): NativeVoiceService | null {
  // iOS keeps voice alive through UIBackgroundModes (audio + voip) and the
  // AudioSession; only Android needs a foreground service.
  if (Platform.OS !== 'android') return null;
  try {
    return requireOptionalNativeModule<NativeVoiceService>('ScreenRecorder');
  } catch {
    return null;
  }
}

/**
 * Starts (or refreshes) the Android foreground service ("In voice" notification)
 * that stops the OS from muting the mic / freezing the socket when the app
 * goes to the background. Also carries the current mute/deafen state so the
 * notification's own Mute/Deafen buttons show the right label — call this
 * again any time either changes. No-op on iOS and on older APKs without the
 * native service.
 *
 * `room` used to always collapse to 'team'/'guild' here, so tapping the
 * notification body while in Game or Direct voice opened Team Voice instead
 * of the game room / call that notification was actually for. `gameRoomId` /
 * `peerId` let the native side build a deep link back to the right place.
 */
export function startVoiceBackground(
  title: string,
  text: string,
  state: {
    muted?: boolean;
    deafened?: boolean;
    room?: VoiceBackgroundRoom;
    gameRoomId?: string;
    peerId?: string;
    connectedAtMs?: number;
    peerName?: string;
  } = {},
): void {
  try {
    const native = loadNative();
    try {
      native?.startVoiceService?.(
        title,
        text,
        !!state.muted,
        !!state.deafened,
        state.room ?? 'team',
        state.gameRoomId ?? '',
        state.peerId ?? '',
        {
          connectedAtMs: state.connectedAtMs ?? 0,
          peerName: state.peerName ?? '',
        },
      );
    } catch {
      // Older APKs still expose the 7-argument keep-alive entry point.
      (
        native?.startVoiceService as
          | ((
              title: string,
              text: string,
              muted: boolean,
              deafened: boolean,
              room: string,
              gameRoomId: string,
              peerId: string,
            ) => boolean)
          | undefined
      )?.(
        title,
        text,
        !!state.muted,
        !!state.deafened,
        state.room ?? 'team',
        state.gameRoomId ?? '',
        state.peerId ?? '',
      );
    }
  } catch (err) {
    console.warn('startVoiceBackground failed (voice still works in foreground):', err);
  }
}

export function stopVoiceBackground(): void {
  try {
    loadNative()?.stopVoiceService?.();
  } catch {
    // ignore
  }
}

/**
 * Fires when the user taps Mute / Deafen / Leave on the ongoing-call
 * notification while the app is backgrounded — same three actions WhatsApp's
 * call notification offers. No-op (never fires) on iOS or without the native
 * module.
 */
export function addVoiceNotificationActionListener(
  listener: (action: VoiceNotificationAction) => void,
): () => void {
  const native = loadNative();
  if (!native?.addListener) return () => undefined;
  const sub = native.addListener('onVoiceAction', (event) => {
    if (event?.action) listener(event.action);
  });
  return () => sub.remove();
}
