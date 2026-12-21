import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { useTheme } from '../theme/ThemeContext';
import { AppIcon } from './AppIcon';
import { opaqueDialogColor } from './dialogSurface';
import { AppErrorPayload, dismissAppError, setErrorListener } from './errorBus';

type CardProps = {
  title?: string;
  message?: string | null;
  error?: unknown;
  fallback?: string;
  actionLabel?: string;
  onAction?: () => void;
};

function resolveMessage(props: CardProps): string {
  if (props.error !== undefined) {
    return apiErrorMessage(props.error, props.fallback ?? props.message ?? 'Something went wrong');
  }
  return (props.message ?? props.fallback ?? 'Something went wrong').trim();
}

/** Shared error presentation for inline states and the app-wide error dialog. */
export function AppErrorCard({
  title = 'Something Went Wrong',
  actionLabel,
  onAction,
  ...rest
}: CardProps) {
  const { colors, themeId } = useTheme();
  const message = resolveMessage(rest);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: opaqueDialogColor(themeId),
          borderColor: colors.glassBorder,
        },
      ]}
      accessibilityViewIsModal
      accessibilityRole="alert"
    >
      <View style={[styles.iconWrap, { backgroundColor: 'rgba(248,113,113,0.14)', borderColor: 'rgba(248,113,113,0.35)' }]}>
        <AppIcon name="information-circle-outline" size={26} color={colors.danger} />
      </View>
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.message, { color: colors.textMuted }]}>{message}</Text>
      {onAction ? (
        <Pressable
          onPress={onAction}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: colors.chrome },
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={actionLabel ?? 'OK'}
        >
          <Text style={[styles.buttonText, { color: colors.chromeInk }]}>
            {actionLabel ?? 'OK'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Centered inline error for a screen that could not load its content. */
export function AppErrorState(props: CardProps) {
  return (
    <View style={styles.inline}>
      <AppErrorCard {...props} />
    </View>
  );
}

/** App-root dialog used instead of error toasts. */
export function AppErrorHost() {
  const [payload, setPayload] = useState<AppErrorPayload | null>(null);

  useEffect(() => {
    setErrorListener(setPayload);
    return () => setErrorListener(null);
  }, []);

  const close = useCallback(() => {
    setPayload(null);
    dismissAppError();
  }, []);

  if (!payload) return null;

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={close}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <AppErrorCard
          title={payload.title}
          message={payload.message}
          actionLabel="OK"
          onAction={close}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  inline: {
    flex: 1,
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
    alignItems: 'center',
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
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
    lineHeight: 21,
    textAlign: 'center',
  },
  button: {
    alignSelf: 'stretch',
    marginTop: 8,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: { opacity: 0.75 },
});
