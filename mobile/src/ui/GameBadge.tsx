import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

/**
 * Compact game letter chips for Content Creators.
 * Free Fire uses **V** (visible from afar) — not chat's seat-tag "F".
 * Guild-only members never get these; Pro is separate (`ProBadge`).
 * Creator hexagon V + esports PRO are image badges (`CreatorBadge` / `ProBadge`).
 */

const V_BADGE = require('../../assets/badges/v-badge.png');
const PRO_BADGE = require('../../assets/badges/pro-badge.png');

/** Shared on-screen size — both image badges match. */
const BADGE_SIZE = 22;

const META: Record<string, { letter: string; label: string; bg: string; fg: string }> = {
  FREE_FIRE: { letter: 'V', label: 'Free Fire', bg: '#f97316', fg: '#1a0a00' },
  BGMI: { letter: 'B', label: 'BGMI', bg: '#eab308', fg: '#1a1400' },
  MOBILE_LEGENDS: { letter: 'M', label: 'Mobile Legends', bg: '#14b8a6', fg: '#04201c' },
  LOL: { letter: 'L', label: 'League of Legends', bg: '#0ea5e9', fg: '#041018' },
};

function metaFor(game: string) {
  const known = META[game];
  if (known) return known;
  const letter = (game.trim().charAt(0) || '?').toUpperCase();
  return { letter, label: game, bg: '#94a3b8', fg: '#0b0c10' };
}

export function GameBadge({ game }: { game: string }) {
  const { letter, label, bg, fg } = metaFor(game);
  return (
    <View
      style={[styles.badge, { backgroundColor: bg }]}
      accessibilityLabel={label}
      accessibilityRole="text"
    >
      <Text style={[styles.letter, { color: fg }]}>{letter}</Text>
    </View>
  );
}

export function GameBadgeRow({ games }: { games: string[] }) {
  if (!games.length) {
    return (
      <View style={[styles.badge, styles.all]} accessibilityLabel="All games">
        <Text style={styles.allLetter}>★</Text>
      </View>
    );
  }
  return (
    <View style={styles.row}>
      {games.map((g) => (
        <GameBadge key={g} game={g} />
      ))}
    </View>
  );
}

/** Hexagon V — content creator mark (transparent PNG). */
export function CreatorBadge({ size = BADGE_SIZE }: { size?: number }) {
  return (
    <Image
      source={V_BADGE}
      style={[styles.imgBadge, { width: size, height: size }]}
      accessibilityLabel="Content Creator"
      accessibilityRole="image"
    />
  );
}

/** Crown PRO — roster / esports seat only. Never for guild-only members. */
export function ProBadge({ size = BADGE_SIZE }: { size?: number }) {
  return (
    <Image
      source={PRO_BADGE}
      style={[styles.imgBadge, { width: size, height: size }]}
      accessibilityLabel="Esports Pro"
      accessibilityRole="image"
    />
  );
}

/** Gold crown — org owner. Separate from the esports PRO image. */
export function OwnerBadge({ size = BADGE_SIZE }: { size?: number }) {
  const icon = Math.max(10, Math.round(size * 0.68));
  return (
    <View
      style={[
        styles.ownerBadge,
        {
          width: size,
          height: size,
          borderRadius: Math.max(3, Math.round(size * 0.22)),
        },
      ]}
      accessibilityLabel="Owner"
      accessibilityRole="image"
    >
      <Svg width={icon} height={icon} viewBox="0 0 24 24">
        <Path d="M3 7l4.5 5L12 5l4.5 7L21 7l-2 12H5L3 7z" fill="#f5c542" />
      </Svg>
    </View>
  );
}

/** People mark — org manager, assigned by the owner. */
export function ManagerBadge({ size = BADGE_SIZE }: { size?: number }) {
  const icon = Math.max(10, Math.round(size * 0.72));
  return (
    <View
      style={[
        styles.managerBadge,
        {
          width: size,
          height: size,
          borderRadius: Math.max(3, Math.round(size * 0.22)),
        },
      ]}
      accessibilityLabel="Manager"
      accessibilityRole="image"
    >
      <Svg width={icon} height={icon} viewBox="0 0 24 24" fill="none">
        <Path
          d="M16 19v-1.5a3 3 0 00-3-3H7a3 3 0 00-3 3V19"
          stroke="#93c5fd"
          strokeWidth={2}
          strokeLinecap="round"
        />
        <Circle cx="10" cy="8" r="3" stroke="#93c5fd" strokeWidth={2} />
        <Path
          d="M20 19v-1.5a3 3 0 00-2.2-2.9M15.5 5.2a3 3 0 010 5.6"
          stroke="#93c5fd"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

/** Pencil mark — org editor, assigned by the owner. */
export function EditorBadge({ size = BADGE_SIZE }: { size?: number }) {
  const icon = Math.max(10, Math.round(size * 0.7));
  return (
    <View
      style={[
        styles.editorBadge,
        {
          width: size,
          height: size,
          borderRadius: Math.max(3, Math.round(size * 0.22)),
        },
      ]}
      accessibilityLabel="Editor"
      accessibilityRole="image"
    >
      <Svg width={icon} height={icon} viewBox="0 0 24 24" fill="none">
        <Path d="M12 20h8" stroke="#5eead4" strokeWidth={2} strokeLinecap="round" />
        <Path
          d="M16.2 3.8a2 2 0 012.8 2.8L8 17.6 4 18.6l1-4z"
          stroke="#5eead4"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  all: {
    backgroundColor: 'rgba(201, 204, 209, 0.28)',
  },
  allLetter: {
    fontSize: 11,
    fontWeight: '800',
    color: '#c9ccd1',
  },
  imgBadge: {
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    resizeMode: 'contain',
  },
  ownerBadge: {
    backgroundColor: '#1a1408',
    borderWidth: 1.5,
    borderColor: '#e6b422',
    alignItems: 'center',
    justifyContent: 'center',
  },
  managerBadge: {
    backgroundColor: '#0b1220',
    borderWidth: 1.5,
    borderColor: '#93c5fd',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editorBadge: {
    backgroundColor: '#04201c',
    borderWidth: 1.5,
    borderColor: '#5eead4',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
