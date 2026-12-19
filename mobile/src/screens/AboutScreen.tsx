import React from 'react';
import {
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import { Screen } from '../brand/Screen';
import { LEGAL_URLS } from '../legal/urls';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { AppIcon, AppIconName } from '../ui/AppIcon';
import { SoftPressable } from '../ui/SoftPressable';
import { emitToast } from '../ui/toastBus';

const sacredLogo = require('../../assets/sacred-logo-transparent.png');

const WEBSITE_URL = 'https://www.sacredesports.com/';
const SUPPORT_EMAIL = 'sacredesportsss@gmail.com';

function appVersion(): string {
  return (
    Application.nativeApplicationVersion ??
    Constants.expoConfig?.version ??
    '1.0.0'
  );
}

function buildNumber(): string | null {
  return Application.nativeBuildVersion ?? null;
}

type LinkRowProps = {
  icon: AppIconName;
  label: string;
  subtitle?: string;
  onPress: () => void;
  last?: boolean;
};

function LinkRow({ icon, label, subtitle, onPress, last }: LinkRowProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(aboutStyles);
  return (
    <SoftPressable
      style={[styles.row, last ? null : styles.rowBorder]}
      onPress={onPress}
      pressScale={0.98}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.iconWrap}>
        <AppIcon name={icon} size={18} color={colors.icon} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowLabel}>{label}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
      </View>
      <Text style={styles.chevron}>›</Text>
    </SoftPressable>
  );
}

function openUrl(url: string, failToast: string) {
  void Linking.openURL(url).catch(() => emitToast(failToast));
}

/**
 * App identity — version, publisher, support, and legal links.
 * Settings → Support → About.
 */
export function AboutScreen() {
  const styles = useThemedStyles(aboutStyles);
  const version = appVersion();
  const build = buildNumber();
  const year = new Date().getFullYear();

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <Image
            source={sacredLogo}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel="Sacred Esports"
          />
          <Text style={styles.appName}>Sacred Team Coach</Text>
          <Text style={styles.tagline}>
            Team chat, voice, scrims & habits for esports squads
          </Text>
          <Text style={styles.version}>
            Version {version}
            {build ? ` · Build ${build}` : ''}
          </Text>
          <Text style={styles.publisher}>Published by Sacred Esports</Text>
        </View>

        <Text style={styles.sectionLabel}>Links</Text>
        <View style={styles.group}>
          <LinkRow
            icon="globe-outline"
            label="Website"
            subtitle="www.sacredesports.com"
            onPress={() => openUrl(WEBSITE_URL, 'Could not open website')}
          />
          <LinkRow
            icon="mail-outline"
            label="Support Email"
            subtitle={SUPPORT_EMAIL}
            onPress={() =>
              openUrl(
                `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Sacred Team Coach support')}`,
                'Could not open email',
              )
            }
            last
          />
        </View>

        <Text style={styles.sectionLabel}>Legal</Text>
        <View style={styles.group}>
          <LinkRow
            icon="shield-outline"
            label="Privacy Policy"
            onPress={() =>
              openUrl(LEGAL_URLS.privacy, 'Could not open Privacy Policy')
            }
          />
          <LinkRow
            icon="book-outline"
            label="Terms of Service"
            onPress={() => openUrl(LEGAL_URLS.terms, 'Could not open Terms')}
            last
          />
        </View>

        <Text style={styles.copyright}>
          © {year} Sacred Esports. All rights reserved.
        </Text>
      </ScrollView>
    </Screen>
  );
}

function aboutStyles(c: ThemeColors) {
  return {
    content: {
      padding: 16,
      paddingBottom: 40,
    },
    hero: {
      alignItems: 'center' as const,
      marginBottom: 8,
      paddingVertical: 12,
    },
    logo: {
      width: 96,
      height: 96,
      marginBottom: 12,
    },
    appName: {
      color: c.text,
      fontSize: 22,
      fontWeight: '800' as const,
      letterSpacing: -0.3,
      textAlign: 'center' as const,
    },
    tagline: {
      color: c.textMuted,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center' as const,
      marginTop: 8,
      paddingHorizontal: 12,
    },
    version: {
      color: c.link,
      fontSize: 13,
      fontWeight: '700' as const,
      marginTop: 12,
    },
    publisher: {
      color: c.textDim,
      fontSize: 12,
      fontWeight: '600' as const,
      marginTop: 4,
    },
    sectionLabel: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      letterSpacing: 0.6,
      textTransform: 'uppercase' as const,
      marginTop: 18,
      marginBottom: 8,
      marginLeft: 4,
    },
    group: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      overflow: 'hidden' as const,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      paddingVertical: 14,
      paddingHorizontal: 12,
    },
    rowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    iconWrap: {
      width: 36,
      height: 36,
      borderRadius: 10,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    rowBody: {
      flex: 1,
      gap: 2,
      minWidth: 0,
    },
    rowLabel: {
      color: c.text,
      fontSize: 15,
      fontWeight: '600' as const,
    },
    rowSub: {
      color: c.textDim,
      fontSize: 12,
    },
    chevron: {
      color: c.textDim,
      fontSize: 22,
      fontWeight: '300' as const,
      lineHeight: 24,
    },
    copyright: {
      color: c.textDim,
      fontSize: 12,
      textAlign: 'center' as const,
      marginTop: 28,
      lineHeight: 18,
    },
  };
}
