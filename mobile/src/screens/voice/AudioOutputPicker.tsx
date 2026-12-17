import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../ui/AppIcon';
import { haptic } from '../../ui/haptics';
import {
  audioOutputIcon,
  audioOutputLabel,
  isExternalOutput,
  nextToggleOutput,
  type AudioOutputId,
} from '../../voice/audioOutputs';
import { useAudioOutput } from '../../voice/useAudioOutput';

const BT_BLUE = '#60a5fa';
const ACTIVE_GREEN = '#22c55e';

/**
 * Single in-call audio button (not three separate route icons).
 *
 * - Default icon = phone earpiece.
 * - Tap flips earpiece ↔ speaker when those are the only options.
 * - When bluetooth / wired headphones are connected, tap opens a sheet so
 *   the user can pick among Phone / Speaker / Headphones / Bluetooth.
 * - Bluetooth stays visually highlighted while connected/active so the
 *   video-call path is obvious (BT often auto-routes on join).
 */
export function AudioOutputPicker({
  enabled,
  style,
}: {
  /** Only true while an AudioSession is running (i.e. in a call). */
  enabled: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { outputs, active, select, openSystemPicker } = useAudioOutput(enabled);
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();

  // Nothing to switch between — don't show a dead button.
  if (outputs.length < 2 && !openSystemPicker) return null;

  const needsMenu =
    outputs.some(isExternalOutput) ||
    outputs.length > 2 ||
    !!openSystemPicker;

  const bluetoothConnected = outputs.includes('bluetooth');
  const bluetoothActive = active === 'bluetooth';

  const onPress = () => {
    haptic('light');
    if (!needsMenu) {
      const next = nextToggleOutput(outputs, active);
      if (next) select(next);
      return;
    }
    setOpen(true);
  };

  const choose = (id: AudioOutputId) => {
    haptic('light');
    select(id);
    setOpen(false);
  };

  const toolbarIconColor = bluetoothActive
    ? BT_BLUE
    : active === 'headset'
      ? ACTIVE_GREEN
      : '#fff';

  return (
    <>
      <Pressable
        style={[
          style,
          bluetoothActive && styles.toolbarBluetooth,
          bluetoothConnected && !bluetoothActive && styles.toolbarBluetoothHint,
        ]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={
          active
            ? `Audio output: ${audioOutputLabel(active)}. Tap to switch.`
            : 'Audio output'
        }
      >
        <AppIcon
          name={audioOutputIcon(active)}
          size={22}
          color={toolbarIconColor}
        />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          {/* Swallow taps on the sheet itself so it doesn't close under them. */}
          <Pressable
            style={[
              styles.sheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
            onPress={() => undefined}
          >
            <View style={styles.grabber} />
            <Text style={styles.title}>Audio Output</Text>

            {outputs.map((id) => {
              const isActive = id === active;
              const isBt = id === 'bluetooth';
              return (
                <Pressable
                  key={id}
                  style={[
                    styles.row,
                    isActive && styles.rowActive,
                    isBt && styles.rowBluetooth,
                    isBt && isActive && styles.rowBluetoothActive,
                  ]}
                  onPress={() => choose(id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                >
                  <AppIcon
                    name={audioOutputIcon(id)}
                    size={20}
                    color={
                      isBt
                        ? BT_BLUE
                        : isActive
                          ? ACTIVE_GREEN
                          : 'rgba(255,255,255,0.8)'
                    }
                  />
                  <Text
                    style={[
                      styles.rowText,
                      isActive && styles.rowTextActive,
                      isBt && styles.rowTextBluetooth,
                    ]}
                  >
                    {audioOutputLabel(id)}
                    {isBt ? ' · Connected' : ''}
                  </Text>
                  {isActive ? (
                    <AppIcon
                      name="checkmark"
                      size={18}
                      color={isBt ? BT_BLUE : ACTIVE_GREEN}
                    />
                  ) : null}
                </Pressable>
              );
            })}

            {openSystemPicker ? (
              <Pressable
                style={[styles.row, styles.rowBluetooth]}
                onPress={() => {
                  setOpen(false);
                  openSystemPicker();
                }}
                accessibilityRole="button"
              >
                <AppIcon name="bluetooth" size={20} color={BT_BLUE} />
                <Text style={[styles.rowText, styles.rowTextBluetooth]}>
                  Other Devices…
                </Text>
              </Pressable>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#16171b',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginBottom: 12,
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
  toolbarBluetooth: {
    backgroundColor: 'rgba(96,165,250,0.28)',
    borderWidth: 1.5,
    borderColor: 'rgba(96,165,250,0.85)',
  },
  toolbarBluetoothHint: {
    borderWidth: 1,
    borderColor: 'rgba(96,165,250,0.45)',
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
  rowBluetooth: {
    borderWidth: 1,
    borderColor: 'rgba(96,165,250,0.35)',
    backgroundColor: 'rgba(96,165,250,0.08)',
  },
  rowBluetoothActive: {
    backgroundColor: 'rgba(96,165,250,0.2)',
    borderColor: 'rgba(96,165,250,0.75)',
  },
  rowText: {
    flex: 1,
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  rowTextActive: {
    color: ACTIVE_GREEN,
  },
  rowTextBluetooth: {
    color: BT_BLUE,
  },
});
