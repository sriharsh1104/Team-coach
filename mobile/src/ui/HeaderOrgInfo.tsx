import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { SoftPressable } from './SoftPressable';
import { PingLabel } from './PingLabel';
import { emitToast } from './toastBus';
import {
  ensureOrgHeaderFetched,
  getOrgHeaderCache,
  OrgHeaderInfo,
  subscribeOrgHeaderCache,
  updateOrgHeaderCache,
} from './orgHeaderCache';

export { updateOrgHeaderCache, clearOrgHeaderCache } from './orgHeaderCache';

/**
 * Home-matching shell title: org (or guild) name + live ping on top, org
 * code · guild UID underneath (each tappable to copy). Section name lives on
 * the ChatFlowHeader row below (back + title), not here.
 */
export function HeaderOrgInfo({ fallbackTitle }: { fallbackTitle?: string }) {
  const { org, guild } = useAuth();
  const { colors } = useTheme();
  const [info, setInfo] = useState<OrgHeaderInfo | null>(getOrgHeaderCache());

  useEffect(() => {
    const unsub = subscribeOrgHeaderCache(setInfo);
    if (org) ensureOrgHeaderFetched();
    return unsub;
  }, [org]);

  const copyOrgCode = async () => {
    if (!info?.orgCode) return;
    await Clipboard.setStringAsync(info.orgCode);
    emitToast('Org code copied', 1500);
  };

  const copyGuildUid = async () => {
    if (!info?.freeFireGuildId) return;
    await Clipboard.setStringAsync(info.freeFireGuildId);
    emitToast('Guild UID copied', 1500);
  };

  const identity = org?.name ?? guild?.name ?? fallbackTitle ?? '';

  return (
    <View style={styles.block}>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          {identity}
        </Text>
        {identity ? <PingLabel style={styles.ping} /> : null}
      </View>
      {org && info ? (
        <View style={styles.subtitleRow}>
          <SoftPressable
            onPress={() => void copyOrgCode()}
            accessibilityRole="button"
            accessibilityLabel="Copy Org Code"
            hitSlop={6}
            pressScale={0.97}
            style={styles.codeHit}
          >
            <Text
              style={[styles.code, { color: colors.link }]}
              numberOfLines={1}
            >
              Org Code: {info.orgCode}
            </Text>
          </SoftPressable>
          {info.freeFireGuildId ? (
            <SoftPressable
              onPress={() => void copyGuildUid()}
              accessibilityRole="button"
              accessibilityLabel="Copy Guild UID"
              hitSlop={6}
              pressScale={0.97}
              style={styles.codeHit}
            >
              <Text
                style={[styles.code, { color: colors.link }]}
                numberOfLines={1}
              >
                · UID {info.freeFireGuildId}
              </Text>
            </SoftPressable>
          ) : null}
        </View>
      ) : guild?.name ? (
        <Text
          style={[styles.subtitle, { color: colors.textMuted }]}
          numberOfLines={1}
        >
          Guild
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { minWidth: 0, flexShrink: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    minWidth: 0,
  },
  title: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '700',
    textTransform: 'capitalize',
    letterSpacing: -0.2,
  },
  ping: { fontSize: 12, textTransform: 'none' },
  subtitleRow: {
    marginTop: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    minWidth: 0,
    gap: 6,
  },
  codeHit: { flexShrink: 1, minWidth: 0 },
  subtitle: { fontSize: 11 },
  code: { fontSize: 11, fontWeight: '700' },
});
