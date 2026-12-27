import React, { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon, type AppIconName } from '../../ui/AppIcon';
import { haptic } from '../../ui/haptics';

type Row = {
  key: string;
  label: string;
  icon: AppIconName;
  active?: boolean;
  onPress: () => void;
};

/**
 * In-call ⋮ menu — screen share, music share and deafen live here so the
 * bottom bar stays to mic / speaker / leave. Direct 1-on-1 also gets Switch
 * to Video.
 *
 * Opens as a card sitting just above the control that launched it (the
 * fullscreen ⋮ bar, or the roster bottom bar) so the section stays next to
 * the button instead of jumping to the top of the call.
 */
export function VoiceMoreSheet({
  visible,
  onClose,
  isScreenSharing,
  musicShareLocal,
  musicShareBusy,
  onToggleScreenShare,
  onMusicPress,
  allowVideoSwitch = false,
  isCameraOn = false,
  onToggleCamera,
  isDeafened = false,
  onToggleDeafen,
  /** Distance from the parent bottom to the top of the call controls. */
  bottomOffset = 88,
}: {
  visible: boolean;
  onClose: () => void;
  isScreenSharing: boolean;
  /** True when *we* are the one sharing music. */
  musicShareLocal: boolean;
  /** True when someone else is already sharing (blocks starting ours). */
  musicShareBusy: boolean;
  onToggleScreenShare: () => void;
  onMusicPress: () => void;
  /** Direct Voice, or self-hosted mediasoup team/guild. */
  allowVideoSwitch?: boolean;
  isCameraOn?: boolean;
  onToggleCamera?: () => void;
  isDeafened?: boolean;
  onToggleDeafen?: () => void;
  bottomOffset?: number;
}) {
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  const rows: Row[] = [];
  if (allowVideoSwitch && onToggleCamera) {
    rows.push({
      key: 'video',
      label: isCameraOn ? 'Turn Off Video' : 'Switch to Video',
      icon: 'videocam-outline',
      active: isCameraOn,
      onPress: () => {
        haptic('light');
        onClose();
        onToggleCamera();
      },
    });
  }
  rows.push(
    {
      key: 'screen',
      label: isScreenSharing ? 'Stop Screen Share' : 'Share Screen',
      icon: 'phone-portrait-outline',
      active: isScreenSharing,
      onPress: () => {
        haptic('light');
        onClose();
        onToggleScreenShare();
      },
    },
    {
      key: 'music',
      label: musicShareLocal
        ? 'Stop Music Share'
        : musicShareBusy
          ? 'Music Share (In Use)'
          : 'Share Music',
      icon: 'musical-notes',
      active: musicShareLocal,
      onPress: () => {
        haptic('light');
        onClose();
        onMusicPress();
      },
    },
  );
  if (onToggleDeafen) {
    rows.push({
      key: 'deafen',
      label: isDeafened ? 'Hear Others Again' : 'Silence Others (Deafen)',
      icon: isDeafened ? 'ear-off' : 'ear',
      active: isDeafened,
      onPress: () => {
        haptic('light');
        onClose();
        onToggleDeafen();
      },
    });
  }

  if (!visible) return null;

  return (
    <View
      style={[styles.overlay, { bottom: bottomOffset }]}
      pointerEvents="box-none"
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={styles.sheet}
          onPress={() => undefined}
          testID="call-options-sheet"
        >
          <Text style={styles.title}>Call Options</Text>
          {rows.map((row) => (
            <Pressable
              key={row.key}
              style={[styles.row, row.active && styles.rowActive]}
              onPress={row.onPress}
              accessibilityRole="button"
              accessibilityLabel={row.label}
              accessibilityState={{ selected: !!row.active }}
            >
              <AppIcon
                name={row.icon}
                size={20}
                color={row.active ? '#22c55e' : 'rgba(255,255,255,0.8)'}
              />
              <Text style={[styles.rowText, row.active && styles.rowTextActive]}>
                {row.label}
              </Text>
              {row.active ? (
                <AppIcon name="checkmark" size={18} color="#22c55e" />
              ) : null}
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    elevation: 40,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#16171b',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  title: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 8,
    marginLeft: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  rowActive: {
    backgroundColor: 'rgba(34,197,94,0.12)',
  },
  rowText: {
    flex: 1,
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  rowTextActive: {
    color: '#22c55e',
  },
});
