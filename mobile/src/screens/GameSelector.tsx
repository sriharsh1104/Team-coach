import React, { useState } from 'react';
import { Modal, Pressable, Text, View, StyleSheet } from 'react-native';
import { GAME_OPTIONS, ProfileGameId } from '../api/profileGames';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { SoftPressable } from '../ui/SoftPressable';
import { confirmAsync } from '../ui/confirmAsync';

function gameOptionLabel(game: string): string {
  return GAME_OPTIONS.find((o) => o.id === game)?.label ?? game;
}

interface Props {
  value: string;
  onChange: (game: ProfileGameId) => void;
  /** Shown in the confirm copy, e.g. member name. */
  memberName?: string;
}

/**
 * Owner-only control to move a member's roster + guild seat to a different
 * game. Members never see this on themselves — it's set once at join time
 * and only the org owner can move it afterward.
 */
export function GameSelector({ value, onChange, memberName }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(gameSelectorStyles);
  const [open, setOpen] = useState(false);

  const pick = async (game: ProfileGameId) => {
    setOpen(false);
    if (game === value) return;
    const who = memberName?.trim() || 'this member';
    const confirmed = await confirmAsync(
      'Change Game',
      `Move ${who} to ${gameOptionLabel(game)}? Their roster and guild seat both move together.`,
      'Move',
      'Cancel',
      false,
    );
    if (!confirmed) return;
    onChange(game);
  };

  return (
    <>
      <SoftPressable
        style={styles.trigger}
        onPress={() => setOpen(true)}
        pressScale={0.96}
        accessibilityRole="button"
        accessibilityLabel={`Change game, currently ${gameOptionLabel(value)}`}
      >
        <Text style={styles.triggerText}>{gameOptionLabel(value)}</Text>
        <Text style={styles.chevron}>▾</Text>
      </SoftPressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
        statusBarTranslucent
      >
        <View style={staticStyles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
            accessibilityLabel="Dismiss"
          />
          <View
            style={[
              staticStyles.card,
              { backgroundColor: colors.glassFillStrong, borderColor: colors.glassBorder },
            ]}
          >
            <Text style={[staticStyles.title, { color: colors.text }]}>
              Select Game
            </Text>
            <Text style={[staticStyles.message, { color: colors.textMuted }]}>
              {memberName
                ? `Choose a game for ${memberName}.`
                : 'Choose a game.'}
            </Text>
            <View style={staticStyles.options}>
              {GAME_OPTIONS.map((option) => {
                const isActive = value === option.id;
                return (
                  <SoftPressable
                    key={option.id}
                    style={[styles.option, isActive && styles.optionActive]}
                    onPress={() => void pick(option.id)}
                    pressScale={0.97}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    accessibilityLabel={`Select ${option.label}`}
                  >
                    <Text
                      style={
                        isActive ? styles.optionTextActive : styles.optionText
                      }
                    >
                      {option.label}
                    </Text>
                  </SoftPressable>
                );
              })}
            </View>
            <Pressable
              onPress={() => setOpen(false)}
              style={({ pressed }) => [
                staticStyles.cancelBtn,
                {
                  borderColor: colors.border,
                  backgroundColor: colors.surface,
                },
                pressed && staticStyles.btnPressed,
              ]}
              accessibilityLabel="Cancel"
            >
              <Text style={[staticStyles.cancelLabel, { color: colors.text }]}>
                Cancel
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

/** Layout-only — identical across every theme, safe as a static StyleSheet. */
const staticStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    gap: 12,
    zIndex: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 4,
  },
  options: { gap: 8 },
  cancelBtn: {
    marginTop: 4,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  cancelLabel: { fontSize: 15, fontWeight: '700' },
  btnPressed: { opacity: 0.72 },
});

/** Theme-dependent — rebuilt live by useThemedStyles() on every theme change. */
function gameSelectorStyles(c: ThemeColors) {
  return {
    trigger: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 4,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 8,
      paddingVertical: 4,
      paddingHorizontal: 8,
      backgroundColor: c.surface,
      maxWidth: 110,
    },
    triggerText: {
      color: c.text,
      fontWeight: '700' as const,
      fontSize: 12,
      flexShrink: 1,
    },
    chevron: {
      color: c.textMuted,
      fontSize: 10,
      fontWeight: '700' as const,
    },
    option: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingVertical: 12,
      paddingHorizontal: 16,
      backgroundColor: c.surface,
      alignItems: 'center' as const,
    },
    optionActive: {
      backgroundColor: c.chrome,
      borderColor: c.chrome,
    },
    optionText: { color: c.textMuted, fontWeight: '600' as const, fontSize: 15 },
    optionTextActive: {
      color: c.chromeInk,
      fontWeight: '700' as const,
      fontSize: 15,
    },
  };
}
