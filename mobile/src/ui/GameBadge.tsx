import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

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
});
