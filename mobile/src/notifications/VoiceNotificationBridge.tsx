import { useCallback, useEffect } from 'react';
import { BackHandler, Linking, Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { navigationRef, navigateToGameRoom, navigateToVoice } from '../navigation/navigationRef';
import {
  OpenVoiceRequest,
  parseVoiceDeepLink,
  requestOpenVoice,
  subscribeOpenVoice,
} from './openVoiceChannel';
import {
  acceptIncomingDirectCall,
  declineIncomingDirectCall,
  presentIncomingDirectCall,
} from '../voice/directCallSession';
import * as voiceApi from '../api/voice';
import { dismissIncomingCallNotifications } from './incomingCallNotification';
import { unwrapPushData } from './unwrapPushData';

/** Process-wide so remounts don't re-open the same notification / link. */
const handledKeys = new Set<string>();
let initialUrlChecked = false;
let linkListenerInstalled = false;

function handleIncomingUrl(url: string | null | undefined) {
  const req = parseVoiceDeepLink(url);
  if (!req) return;
  requestOpenVoice(req);
}

function ensureLinkListener() {
  if (linkListenerInstalled) return;
  linkListenerInstalled = true;
  Linking.addEventListener('url', ({ url }) => handleIncomingUrl(url));
}
ensureLinkListener();

/**
 * Renders nothing. Opens Team / Guild Voice, the live Games room, or the
 * 1-on-1 call screen when the user taps the ongoing "In voice" notification
 * (deep link) or a `teamcoach://voice/...` URL — whichever one that
 * notification was actually for.
 */
export function VoiceNotificationBridge() {
  const navigation = useNavigation<any>();

  const openVoice = useCallback(
    (req: OpenVoiceRequest) => {
      if (req.room === 'game') {
        navigateToGameRoom(req.gameRoomId);
        return;
      }
      if (req.room === 'direct') {
        if (req.action) void dismissIncomingCallNotifications();
        if (req.action === 'decline') {
          declineIncomingDirectCall();
          // Opened only to say no from the lock screen / shade — go back there.
          void voiceApi
            .declineDirectCall(req.peerId)
            .finally(() => BackHandler.exitApp());
          return;
        }
        presentIncomingDirectCall({
          id: req.peerId,
          name: req.peerName ?? 'Call',
          video: req.video,
        });
        if (req.action === 'accept') acceptIncomingDirectCall();
        navigateToVoice('direct', {
          peerId: req.peerId,
          peerName: req.peerName,
          video: req.video,
        });
        return;
      }
      try {
        navigation.navigate(req.room === 'guild' ? 'GuildVoice' : 'Voice');
      } catch {
        // Navigator not ready / Voice unavailable on this stack.
      }
    },
    [navigation],
  );

  useEffect(() => {
    return subscribeOpenVoice(openVoice);
  }, [openVoice]);

  useEffect(() => {
    if (!initialUrlChecked) {
      initialUrlChecked = true;
      Linking.getInitialURL()
        .then(handleIncomingUrl)
        .catch(() => undefined);
    }
  }, []);

  // Cold-start / background tap of the ongoing-call notification may also
  // surface through expo-notifications when the launch Intent carries data.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let remove: (() => void) | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require('expo-notifications') as typeof import('expo-notifications');
      const handle = (response: {
        notification: { request: { identifier: string; content: { data?: Record<string, unknown> } } };
      } | null | undefined) => {
        if (!response) return;
        const data = unwrapPushData(response.notification.request.content.data);
        const roomRaw = data?.voiceRoom ?? data?.room;
        const type = typeof data?.type === 'string' ? data.type : '';
        const isVoicePush =
          type === 'voice_keepalive' ||
          type === 'voice_invite' ||
          type === 'voice_joined' ||
          type === 'missed_call' ||
          typeof roomRaw === 'string';
        if (!isVoicePush) return;
        const key = `voice-push:${response.notification.request.identifier}`;
        if (handledKeys.has(key)) return;
        if (type === 'missed_call') {
          handledKeys.add(key);
          try {
            if (navigationRef.isReady()) {
              navigationRef.navigate('CallHistory');
            } else {
              navigation.navigate('CallHistory');
            }
          } catch {
            // Call History is missing on this stack — stay put.
          }
          return;
        }
        if (roomRaw === 'direct') {
          const peerId = typeof data?.peerId === 'string' ? data.peerId : '';
          if (!peerId) return;
          handledKeys.add(key);
          requestOpenVoice({
            room: 'direct',
            peerId,
            peerName: typeof data?.peerName === 'string' ? data.peerName : undefined,
            video: data?.video === '1' || data?.video === true,
          });
          return;
        }
        const room =
          roomRaw === 'guild'
            ? 'guild'
            : roomRaw === 'team'
              ? 'team'
              : type === 'voice_invite' || type === 'voice_joined'
                ? 'team'
                : null;
        if (!room) return;
        handledKeys.add(key);
        requestOpenVoice({
          room,
          autoJoin: type === 'voice_invite' || type === 'voice_joined',
        });
      };
      // Only honor a tap from the last ~45s. Replaying an old response on
      // every cold start / login used to dump people into Voice for no reason.
      void Notifications.getLastNotificationResponseAsync?.()
        .then((response) => {
          const date = (response as { notification?: { date?: number } } | null)
            ?.notification?.date;
          const missed =
            (response as { notification?: { request?: { content?: { data?: { type?: string } } } } } | null)
              ?.notification?.request?.content?.data?.type === 'missed_call';
          const maxAge = missed ? 24 * 60 * 60 * 1000 : 45_000;
          if (typeof date === 'number' && Date.now() - date > maxAge) return;
          handle(response);
        })
        .catch(() => undefined);
      const sub = Notifications.addNotificationResponseReceivedListener(handle);
      remove = () => sub.remove();
    } catch {
      // expo-notifications unavailable — deep link path still works.
    }
    return () => remove?.();
  }, [openVoice]);

  return null;
}
