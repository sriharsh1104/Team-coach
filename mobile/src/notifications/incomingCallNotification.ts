import { Platform } from 'react-native';
import { unwrapPushData } from './unwrapPushData';

/**
 * Remove the ringing 1-on-1 call entry from the tray. On Android it loops
 * the ringtone until dismissed, so the in-app Accept / Decline screen calls
 * this as soon as it takes over the ring.
 */
export async function dismissIncomingCallNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    const presented = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter((n) => {
          const data = unwrapPushData(
            n.request.content.data as Record<string, unknown> | undefined,
          );
          return (
            data?.type === 'voice_invite' &&
            (data.voiceRoom ?? data.room) === 'direct'
          );
        })
        .map((n) =>
          Notifications.dismissNotificationAsync(n.request.identifier).catch(
            () => undefined,
          ),
        ),
    );
  } catch {
    // Tray access is best-effort; the native entry also times out after 45s.
  }
}
