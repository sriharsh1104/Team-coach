import { useCallback, useEffect } from 'react';
import { Linking } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useGamesSocket } from './useGamesSocket';
import { parseGameRoomLink } from './gameLinks';
import { confirmAsync } from '../ui/confirmAsync';

/** Process-wide so a remount (account switch, phase change) never re-opens the same invite. */
const handledKeys = new Set<string>();
let initialUrlChecked = false;

/**
 * A shared link can arrive while nobody is mounted to handle it (signed out,
 * still on the login screen). Keep the room id and open it as soon as the
 * bridge mounts after sign-in, instead of dropping the invite.
 */
let activeOpen: ((roomId: string) => void) | null = null;
let pendingRoomId: string | null = null;
let linkListenerInstalled = false;

function handleIncomingUrl(url: string | null | undefined) {
  const roomId = parseGameRoomLink(url);
  if (!roomId) return;
  if (activeOpen) activeOpen(roomId);
  else pendingRoomId = roomId;
}

function ensureLinkListener() {
  if (linkListenerInstalled) return;
  linkListenerInstalled = true;
  Linking.addEventListener('url', ({ url }) => handleIncomingUrl(url));
}
ensureLinkListener();

type NotificationResponseLike = {
  actionIdentifier?: string;
  notification: {
    request: {
      identifier: string;
      content: { data?: Record<string, unknown> };
    };
  };
};

/**
 * Renders nothing. Lives inside the NavigationContainer (signed-in, in an org)
 * and turns game invites into "Join" taps from every entry point:
 *  - live `room:invite` socket event (also delivers invites queued while you
 *    were offline, right after you open the app),
 *  - tapping the push notification (`type: 'game_invite'`),
 *  - a shared `teamcoach://games/room/<id>` link (WhatsApp / Discord message).
 */
export function GameInviteBridge() {
  const navigation = useNavigation<any>();

  const openRoom = useCallback(
    (roomId: string, game?: string) => {
      try {
        navigation.navigate('GameRoom', { roomId, game });
      } catch {
        // Navigator not ready / route unavailable in this phase — ignore.
      }
    },
    [navigation],
  );

  useGamesSocket({
    onInvite: ({ room, from }) => {
      const key = `invite:${room.id}:${from.userId}`;
      if (handledKeys.has(key)) return;
      handledKeys.add(key);
      void confirmAsync(
        `${from.name} invited you`,
        `Join their ${room.title} room?`,
        'Join',
        'Not now',
        false,
      ).then((ok) => {
        if (ok) openRoom(room.id, room.game);
      });
    },
  });

  // Shared link (cold start + while running + received before sign-in).
  useEffect(() => {
    activeOpen = (roomId) => openRoom(roomId);
    if (pendingRoomId) {
      const roomId = pendingRoomId;
      pendingRoomId = null;
      openRoom(roomId);
    }
    if (!initialUrlChecked) {
      initialUrlChecked = true;
      Linking.getInitialURL()
        .then(handleIncomingUrl)
        .catch(() => undefined);
    }
    return () => {
      activeOpen = null;
    };
  }, [openRoom]);

  // Tapping the "X invited you to play" push notification.
  useEffect(() => {
    let remove: (() => void) | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require('expo-notifications') as typeof import('expo-notifications');
      const handle = (response: NotificationResponseLike | null | undefined) => {
        if (!response) return;
        const data = response.notification.request.content.data;
        if (data?.type !== 'game_invite' || typeof data.roomId !== 'string') return;
        const key = `push:${response.notification.request.identifier}`;
        if (handledKeys.has(key)) return;
        handledKeys.add(key);
        openRoom(data.roomId, typeof data.game === 'string' ? data.game : undefined);
        // Don't leave a stale response that re-opens GameRoom on every cold start.
        void Notifications.clearLastNotificationResponseAsync?.().catch(
          () => undefined,
        );
      };
      void Notifications.getLastNotificationResponseAsync?.()
        .then((response) => {
          // Ignore ancient taps left over from a previous session — those made
          // kill→reopen land on GameRoom instead of Chat home.
          const date =
            (
              response as
                | { notification?: { date?: number } }
                | null
                | undefined
            )?.notification?.date ?? 0;
          if (date && Date.now() - date > 45_000) {
            void Notifications.clearLastNotificationResponseAsync?.().catch(
              () => undefined,
            );
            return;
          }
          handle(response);
        })
        .catch(() => undefined);
      const sub = Notifications.addNotificationResponseReceivedListener(handle);
      remove = () => sub.remove();
    } catch {
      // expo-notifications unavailable (web / tests) — invites still arrive live.
    }
    return () => remove?.();
  }, [openRoom]);

  return null;
}
