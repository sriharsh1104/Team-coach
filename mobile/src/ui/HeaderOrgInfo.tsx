import React, { useEffect, useId, useState } from 'react';
import { StyleSheet, Text, TextStyle, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { SoftPressable } from './SoftPressable';
import { PingLabel } from './PingLabel';
import { AppIcon } from './AppIcon';
import { claimCopyFeedback, subscribeCopyFeedback } from './copyFeedbackBus';
import {
  ensureOrgHeaderFetched,
  getOrgHeaderCache,
  OrgHeaderInfo,
  subscribeOrgHeaderCache,
  updateOrgHeaderCache,
} from './orgHeaderCache';

export { updateOrgHeaderCache, clearOrgHeaderCache } from './orgHeaderCache';

/**
 * Tappable org code / guild UID. Click copies; the icon flips to a tick
 * so there is no toast.
 */
export function HeaderCopyChip({
  label,
  value,
  accessibilityLabel,
  fontSize = 11,
}: {
  label: string;
  value: string;
  accessibilityLabel: string;
  fontSize?: number;
}) {
  const id = useId();
  const { colors, themeId } = useTheme();
  const [justCopied, setJustCopied] = useState(false);

  useEffect(() => {
    return subscribeCopyFeedback((activeId) => {
      setJustCopied(activeId === id);
    });
  }, [id]);

  const onCopy = async () => {
    if (!value.trim()) return;
    await Clipboard.setStringAsync(value);
    claimCopyFeedback(id);
  };

  const checkColor = themeId === 'black' ? '#4ade80' : '#15803d';
  const textStyle: TextStyle = {
    color: colors.link,
    fontSize,
    fontWeight: '700',
  };

  return (
    <SoftPressable
      onPress={() => void onCopy()}
      accessibilityRole="button"
      accessibilityLabel={justCopied ? 'Copied' : accessibilityLabel}
      hitSlop={8}
      pressScale={0.97}
      style={styles.chip}
    >
      <AppIcon
        name={justCopied ? 'checkmark' : 'copy-outline'}
        size={12}
        color={justCopied ? checkColor : colors.link}
      />
      <Text style={textStyle} numberOfLines={1}>
        {label}
      </Text>
    </SoftPressable>
  );
}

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
    if (org || guild) ensureOrgHeaderFetched(org ? 'org' : 'guild');
    return unsub;
  }, [org, guild]);

  const identity = org?.name ?? guild?.name ?? fallbackTitle ?? '';

  return (
    <View style={styles.block}>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          {identity}
        </Text>
        {identity ? <PingLabel style={styles.ping} /> : null}
      </View>
      {(org || guild) && info && (info.orgCode || info.freeFireGuildId) ? (
        <View style={styles.subtitleRow}>
          {info.orgCode ? (
            <HeaderCopyChip
              label={`Org Code: ${info.orgCode}`}
              value={info.orgCode}
              accessibilityLabel="Copy Org Code"
            />
          ) : null}
          {info.freeFireGuildId ? (
            <View style={styles.uidChip}>
              <HeaderCopyChip
                label={`${info.orgCode ? '· ' : ''}UID ${info.freeFireGuildId}`}
                value={info.freeFireGuildId}
                accessibilityLabel="Copy Guild UID"
              />
            </View>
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
    flexWrap: 'wrap',
    minWidth: 0,
    gap: 6,
  },
  /** Keep Guild UID visible beside Org Code — don't let the code chip squeeze it away. */
  uidChip: { flexShrink: 0 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    minWidth: 0,
  },
  subtitle: { fontSize: 11 },
});
