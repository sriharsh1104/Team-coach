import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Screen } from '../../brand/Screen';
import {
  BOOTS_DEFAULT_FLEET,
  GAME_CATALOG,
  GameKind,
  RoomView,
} from '../../api/games';
import { useAuth } from '../../auth/AuthContext';
import { useGamesSocket, tryGames } from '../../games/useGamesSocket';
import { AppIcon } from '../../ui/AppIcon';
import { IconActionButton } from '../../ui/IconActionButton';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { emitToast } from '../../ui/toastBus';
import { SkeletonList } from '../../ui/Skeleton';
import { confirmAsync } from '../../ui/confirmAsync';

/** FlatList needs a stable empty `data` — open rooms render in the header. */
const EMPTY_HUB_ROWS: RoomView[] = [];

const GAME_ACCENT: Record<GameKind, { color: string; tint: string; badge?: string }> = {
  chess: { color: '#e0b84a', tint: 'rgba(224,184,74,0.14)', badge: '3D' },
  ludo: { color: '#f59e0b', tint: 'rgba(245,158,11,0.14)', badge: '3D' },
  rps: { color: '#38bdf8', tint: 'rgba(56,189,248,0.14)', badge: '3D' },
  race: { color: '#ef4444', tint: 'rgba(239,68,68,0.14)', badge: '3D' },
  pool: { color: '#22c55e', tint: 'rgba(34,197,94,0.14)', badge: 'PHYSICS' },
  carrom: { color: '#fb923c', tint: 'rgba(251,146,60,0.14)', badge: 'PHYSICS' },
  uno: { color: '#f43f5e', tint: 'rgba(244,63,94,0.14)' },
  boots: { color: '#06b6d4', tint: 'rgba(6,182,212,0.14)' },
  cut: { color: '#34d399', tint: 'rgba(52,211,153,0.14)' },
  colorstack: { color: '#a855f7', tint: 'rgba(168,85,247,0.14)' },
  sudoku: { color: '#60a5fa', tint: 'rgba(96,165,250,0.14)' },
  tictactoe: { color: '#f472b6', tint: 'rgba(244,114,182,0.14)' },
};

/** Green "voice is live in this room" badge — tapping the room itself (not
 * this badge) is what navigates in, same as any other room row. */
function VoiceBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <View
      style={staticStyles.voiceBadge}
      accessibilityLabel={`${count} in voice`}
    >
      <AppIcon name="headset" size={10} color="#22c55e" />
      <Text style={staticStyles.voiceBadgeText}>{count}</Text>
    </View>
  );
}

/**
 * Games hub: pick a game to host a room, or jump into a teammate's open
 * room. Rooms are org-scoped and live only while someone is in them.
 */
export function GamesHubScreen() {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(hubStyles);
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [mine, setMine] = useState<RoomView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [playerPick, setPlayerPick] = useState<GameKind | null>(null);
  const [fleetPick, setFleetPick] = useState(false);
  // Boots now asks "how many players?" before "what fleet?" — this remembers
  // the player-count answer across that second step.
  const [pendingBootsMax, setPendingBootsMax] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    const [list, current] = await Promise.all([
      tryGames(() => games.listRooms(), 'Could not load games'),
      tryGames(() => games.currentRoom()),
    ]);
    if (list) setRooms(list);
    setMine(current ?? null);
    setLoading(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const games = useGamesSocket({
    onRoomsChanged: () => void refresh(),
    onRoom: (room) => {
      // Keep hub counts / names live while this screen is open.
      setRooms((prev) => {
        const i = prev.findIndex((r) => r.id === room.id);
        if (i < 0) return prev;
        const next = prev.slice();
        next[i] = room;
        return next;
      });
      if (room.players.some((p) => p.userId === user?.id)) setMine(room);
      else setMine((cur) => (cur?.id === room.id ? null : cur));
    },
    // Invites are handled app-wide by <GameInviteBridge/> (one alert, any screen).
  });

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  useEffect(() => {
    if (games.connected) void refresh();
  }, [games.connected, refresh]);

  const openRoom = (room: RoomView) => {
    navigation.navigate('GameRoom', { roomId: room.id, game: room.game });
  };

  const watch = async (roomId: string) => {
    setBusy(true);
    const room = await tryGames(
      () => games.spectateRoom(roomId),
      'Could not start watching',
    );
    setBusy(false);
    if (room) {
      navigation.navigate('GameRoom', {
        roomId: room.id,
        game: room.game,
        spectate: true,
      });
    }
  };

  /**
   * A player can be in one room at a time. Starting/joining another one makes
   * them leave the current room (a forfeit if its game is running), so ask
   * first instead of doing it silently.
   */
  const confirmSwitch = (then: () => void) => {
    if (!mine || mine.status === 'finished') {
      then();
      return;
    }
    const playing = mine.status === 'playing';
    void confirmAsync(
      playing ? 'Leave your running game?' : 'Leave your current room?',
      playing
        ? `You are in a ${mine.title} game. Leaving counts as a forfeit.`
        : `You are in a ${mine.title} room. You can only be in one room at a time.`,
      'Leave & continue',
      'Stay',
      true,
    ).then((ok) => {
      if (ok) then();
    });
  };

  const join = async (roomId: string) => {
    setBusy(true);
    const room = await tryGames(() => games.joinRoom(roomId), 'Could not join');
    setBusy(false);
    if (room) openRoom(room);
  };

  const create = (game: GameKind) => confirmSwitch(() => void createRoom(game));

  const createRoom = async (
    game: GameKind,
    maxPlayers?: number,
    fleet?: number[],
  ) => {
    const spec = GAME_CATALOG.find((g) => g.id === game)!;
    // Player count first (when the game offers a choice at all), so Boots'
    // fleet step below already knows how many opponents to expect.
    if (spec.maxPlayers !== spec.minPlayers && maxPlayers == null) {
      setPlayerPick(game);
      return;
    }
    if (game === 'boots' && fleet == null) {
      setPendingBootsMax(maxPlayers ?? spec.maxPlayers);
      setFleetPick(true);
      return;
    }
    const finalMax = maxPlayers ?? spec.maxPlayers;
    setBusy(true);
    const room = await tryGames(
      () =>
        fleet
          ? games.createRoom(game, finalMax, fleet)
          : games.createRoom(game, finalMax),
      'Could not create room',
    );
    setBusy(false);
    if (room) openRoom(room);
  };

  const FLEET_PRESETS: { label: string; fleet: number[] }[] = [
    { label: 'Classic 5 · 3 · 2', fleet: [...BOOTS_DEFAULT_FLEET] },
    { label: '4 · 3 · 2', fleet: [4, 3, 2] },
    { label: '4 · 3 · 1', fleet: [4, 3, 1] },
    { label: '3 · 2 · 1', fleet: [3, 2, 1] },
    { label: 'Only 4', fleet: [4] },
  ];

  const openRooms = rooms.filter((r) => r.status === 'lobby' && !r.players.some((p) => p.userId === user?.id));
  // Chess / Ludo matches anyone not already in them can drop by and watch —
  // Boots stays off this list since its board would leak to a
  // "spectator" via the same per-player view everyone else gets.
  const liveToWatch = rooms.filter(
    (r) =>
      r.status === 'playing' &&
      r.spectatable &&
      !r.players.some((p) => p.userId === user?.id),
  );

  return (
    <Screen padBottom={false}>
      {/*
        Open / live rooms used to be FlatList `data` while "Create a game"
        lived in ListHeader — so real Join rows always rendered *below* the
        whole catalog. Everything lives in the header now so live rooms stay
        at the top (order: mine → live → open → create).
      */}
      <FlatList
        data={EMPTY_HUB_ROWS}
        keyExtractor={() => 'hub'}
        renderItem={() => null}
        contentContainerStyle={staticStyles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void refresh()} tintColor={colors.chrome} />}
        ListHeaderComponent={
          <View>
            <View style={staticStyles.titleRow}>
              <View style={staticStyles.flex}>
                <Text style={styles.eyebrow}>Play with your team</Text>
                <Text style={styles.title}>Games</Text>
              </View>
              <IconActionButton
                icon="trophy-outline"
                label="Leaderboard"
                onPress={() => navigation.navigate('GamesLeaderboard')}
              />
            </View>

            {mine ? (
              <Pressable style={styles.mineCard} onPress={() => openRoom(mine)} accessibilityRole="button">
                <View style={staticStyles.liveDot} />
                <View style={{ flex: 1 }}>
                  <View style={staticStyles.roomTitleRow}>
                    <Text style={styles.mineTitle} numberOfLines={1}>
                      {mine.status === 'playing' ? 'Game in progress' : 'Your room'} · {mine.title}
                    </Text>
                    <VoiceBadge count={mine.voiceCount} />
                  </View>
                  <Text style={styles.mineSub} numberOfLines={2}>
                    {mine.players.map((p) =>
                      p.userId === user?.id ? `${p.name} (You)` : p.name,
                    ).join(' · ')}
                    {' · '}
                    {mine.players.length}/{mine.maxPlayers} joined
                  </Text>
                </View>
              </Pressable>
            ) : null}

            {liveToWatch.length > 0 ? (
              <>
                <Text style={styles.section}>Live now</Text>
                {liveToWatch.map((item) => {
                  const spec = GAME_CATALOG.find((g) => g.id === item.game);
                  return (
                    <View key={item.id} style={styles.room}>
                      <Text style={staticStyles.roomEmoji}>{spec?.emoji ?? '🎮'}</Text>
                      <View style={{ flex: 1 }}>
                        <View style={staticStyles.roomTitleRow}>
                          <Text style={styles.roomTitle} numberOfLines={2}>
                            {item.players.map((p) => p.name).join(' vs ')}
                          </Text>
                          <VoiceBadge count={item.voiceCount} />
                        </View>
                        <Text style={styles.roomSub}>
                          {item.title} · {item.players.length}/{item.maxPlayers} playing
                          {item.spectators.length > 0
                            ? ` · ${item.spectators.length} watching`
                            : ''}
                        </Text>
                      </View>
                      <Pressable
                        style={[styles.watchBtn, busy && staticStyles.dim]}
                        disabled={busy}
                        onPress={() => void watch(item.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Watch ${item.title}`}
                      >
                        <Text style={styles.watchText}>Watch</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </>
            ) : null}

            <Text style={styles.section}>Open rooms</Text>
            {loading && openRooms.length === 0 ? (
              <SkeletonList count={3} avatarSize={32} />
            ) : null}
            {!loading && openRooms.length === 0 ? (
              <Text style={styles.empty}>
                No one is hosting right now. Create a room and your teammates will see it here.
              </Text>
            ) : null}
            {openRooms.map((item) => {
              const spec = GAME_CATALOG.find((g) => g.id === item.game);
              const host = item.players.find((p) => p.userId === item.hostId);
              const full = item.players.length >= item.maxPlayers;
              return (
                <View key={item.id} style={styles.room}>
                  <Text style={staticStyles.roomEmoji}>{spec?.emoji ?? '🎮'}</Text>
                  <View style={{ flex: 1 }}>
                    <View style={staticStyles.roomTitleRow}>
                      <Text style={styles.roomTitle} numberOfLines={1}>
                        {host?.name ? `${host.name}'s ` : ''}
                        {item.title}
                      </Text>
                      <VoiceBadge count={item.voiceCount} />
                    </View>
                    <Text style={styles.roomSub} numberOfLines={2}>
                      {item.players.length === 0
                        ? 'Waiting for players'
                        : item.players
                            .map((p) =>
                              p.userId === user?.id ? `${p.name} (You)` : p.name,
                            )
                            .join(' · ')}
                      {' · '}
                      {item.players.length}/{item.maxPlayers} joined
                      {host?.name ? ` · host ${host.name}` : ''}
                    </Text>
                  </View>
                  <Pressable
                    style={[styles.joinBtn, (full || busy) && staticStyles.dim]}
                    disabled={full || busy}
                    onPress={() => confirmSwitch(() => void join(item.id))}
                    accessibilityRole="button"
                    accessibilityLabel={`Join ${item.title}`}
                  >
                    <Text style={styles.joinText}>{full ? 'Full' : 'Join'}</Text>
                  </Pressable>
                </View>
              );
            })}

            <Text style={styles.section}>Create a game</Text>
            <View style={staticStyles.cards}>
              {GAME_CATALOG.map((g) => {
                const accent = GAME_ACCENT[g.id];
                return (
                  <Pressable
                    key={g.id}
                    style={({ pressed }) => [
                      styles.card,
                      { borderColor: accent.tint },
                      pressed && staticStyles.cardPressed,
                    ]}
                    onPress={() => void create(g.id)}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={`Create ${g.title} room`}
                  >
                    <View style={[staticStyles.cardTopBar, { backgroundColor: accent.color }]} />
                    <View style={staticStyles.cardHead}>
                      <View
                        style={[
                          staticStyles.cardIconBox,
                          { backgroundColor: accent.tint, borderColor: accent.color },
                        ]}
                      >
                        <Text style={staticStyles.cardEmoji}>{g.emoji}</Text>
                      </View>
                      {accent.badge ? (
                        <View
                          style={[
                            staticStyles.modeTag,
                            { backgroundColor: accent.tint, borderColor: accent.color },
                          ]}
                        >
                          <Text style={[staticStyles.modeTagText, { color: accent.color }]}>
                            {accent.badge}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.cardTitle}>{g.title}</Text>
                    <Text style={styles.cardTag}>{g.tagline}</Text>
                    <View style={staticStyles.cardFoot}>
                      <View style={styles.cardPill}>
                        <Text style={styles.cardPillText}>{g.players}</Text>
                      </View>
                      <Text style={[styles.cardCta, { color: accent.color }]}>Create room</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        }
        ListFooterComponent={
          !games.connected && !loading ? (
            <Text style={styles.offline} onPress={() => emitToast('Reconnecting…')}>
              Connecting to games server…
            </Text>
          ) : null
        }
      />

      <Modal
        visible={!!playerPick}
        transparent
        animationType="fade"
        onRequestClose={() => setPlayerPick(null)}
      >
        <View style={staticStyles.modalBackdrop}>
          <View style={[styles.modalCard]}>
            <Text style={styles.modalTitle}>How many players?</Text>
            <Text style={styles.modalSub}>Teammates join from this screen.</Text>
            {(() => {
              const spec = playerPick
                ? GAME_CATALOG.find((g) => g.id === playerPick)
                : null;
              const min = spec?.minPlayers ?? 2;
              const max = spec?.maxPlayers ?? 4;
              return Array.from({ length: max - min + 1 }, (_, i) => min + i);
            })().map((n) => (
              <Pressable
                key={n}
                style={styles.modalBtn}
                onPress={() => {
                  const game = playerPick;
                  setPlayerPick(null);
                  if (game) void createRoom(game, n);
                }}
                accessibilityRole="button"
                accessibilityLabel={`${n} players`}
              >
                <Text style={styles.modalBtnText}>{n}</Text>
              </Pressable>
            ))}
            <Pressable
              style={styles.modalCancel}
              onPress={() => setPlayerPick(null)}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={fleetPick}
        transparent
        animationType="fade"
        onRequestClose={() => setFleetPick(false)}
      >
        <View style={staticStyles.modalBackdrop}>
          <View style={[styles.modalCard]}>
            <Text style={styles.modalTitle}>Boot sizes</Text>
            <Text style={styles.modalSub}>
              Each player places these boots (horizontal or vertical). First to
              sink the whole enemy fleet wins.
            </Text>
            {FLEET_PRESETS.map((p) => (
              <Pressable
                key={p.label}
                style={styles.modalBtn}
                onPress={() => {
                  setFleetPick(false);
                  const max = pendingBootsMax ?? 2;
                  setPendingBootsMax(null);
                  void createRoom('boots', max, p.fleet);
                }}
                accessibilityRole="button"
                accessibilityLabel={p.label}
              >
                <Text style={styles.modalBtnText}>{p.label}</Text>
              </Pressable>
            ))}
            <Pressable
              style={styles.modalCancel}
              onPress={() => {
                setFleetPick(false);
                setPendingBootsMax(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const staticStyles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  flex: { flex: 1 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 14 },
  cardPressed: { transform: [{ scale: 0.97 }] },
  cardTopBar: { height: 3, borderRadius: 2, marginBottom: 10, opacity: 0.9 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  modeTagText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.8 },
  cardEmoji: { fontSize: 26 },
  cardFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 6,
  },
  roomEmoji: { fontSize: 26, marginRight: 12 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22c55e', marginRight: 10 },
  roomTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  voiceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(34,197,94,0.15)',
  },
  voiceBadgeText: { color: '#22c55e', fontSize: 10, fontWeight: '800' },
  dim: { opacity: 0.5 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
});

function hubStyles(c: ThemeColors) {
  return {
    eyebrow: { color: c.textDim, fontSize: 11, fontWeight: '800' as const, letterSpacing: 1, textTransform: 'uppercase' as const },
    title: { color: c.text, fontSize: 26, fontWeight: '800' as const, marginTop: 2 },
    modalCard: {
      width: '100%' as const,
      maxWidth: 340,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.glassFillStrong,
      padding: 24,
      gap: 10,
    },
    modalTitle: {
      color: c.text,
      fontSize: 18,
      fontWeight: '800' as const,
      textAlign: 'center' as const,
    },
    modalSub: {
      color: c.textMuted,
      fontSize: 13,
      textAlign: 'center' as const,
      marginBottom: 6,
    },
    modalBtn: {
      paddingVertical: 12,
      borderRadius: 12,
      backgroundColor: c.chrome,
      alignItems: 'center' as const,
    },
    modalBtnText: { color: c.chromeInk, fontWeight: '800' as const, fontSize: 16 },
    modalCancel: {
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center' as const,
      marginTop: 4,
    },
    modalCancelText: { color: c.text, fontWeight: '700' as const },
    mineCard: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      marginTop: 14,
      padding: 12,
      borderRadius: 12,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.chrome,
    },
    mineTitle: { color: c.text, fontWeight: '700' as const, flexShrink: 1 },
    mineSub: { color: c.textMuted, fontSize: 12, marginTop: 2 },
    card: {
      flex: 1,
      minWidth: 148,
      padding: 13,
      paddingTop: 10,
      borderRadius: 18,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.border,
      shadowColor: '#000',
      shadowOpacity: 0.22,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
      elevation: 4,
    },
    cardTitle: { color: c.text, fontWeight: '800' as const, fontSize: 15, marginTop: 10 },
    cardTag: { color: c.textMuted, fontSize: 12, marginTop: 3, minHeight: 32 },
    cardPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: c.bg, borderWidth: 1, borderColor: c.border },
    cardPillText: { color: c.textMuted, fontSize: 10, fontWeight: '700' as const },
    cardCta: { color: c.link, fontWeight: '800' as const, fontSize: 12 },
    section: { color: c.textMuted, fontSize: 11, fontWeight: '800' as const, letterSpacing: 0.8, textTransform: 'uppercase' as const, marginTop: 24, marginBottom: 8 },
    empty: { color: c.textDim, fontSize: 13, lineHeight: 18 },
    room: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      padding: 12,
      borderRadius: 12,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      marginBottom: 8,
    },
    roomTitle: { color: c.text, fontWeight: '700' as const, flexShrink: 1 },
    roomSub: { color: c.textMuted, fontSize: 12, marginTop: 2 },
    joinBtn: { backgroundColor: c.chrome, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 8 },
    joinText: { color: c.chromeInk, fontWeight: '800' as const },
    watchBtn: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    watchText: { color: c.text, fontWeight: '800' as const },
    offline: { color: c.textDim, fontSize: 12, textAlign: 'center' as const, marginTop: 16 },
  };
}
