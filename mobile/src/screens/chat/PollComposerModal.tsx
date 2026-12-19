import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../../ui/AppIcon';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { GlassBackdrop } from '../../ui/glass';

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (input: {
    question: string;
    options: string[];
    allowMultipleAnswers: boolean;
  }) => Promise<void>;
};

function uniqueOptions(raw: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of raw) {
    const t = o.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

export function PollComposerModal({ visible, onClose, onSubmit }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(composerStyles);
  const insets = useSafeAreaInsets();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setQuestion('');
    setOptions(['', '']);
    setAllowMultiple(false);
    setError(null);
    setBusy(false);
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const cleanedOptions = uniqueOptions(options);
  const canSend =
    question.trim().length > 0 && cleanedOptions.length >= 2 && !busy;

  const send = async () => {
    if (!canSend) return;
    if (cleanedOptions.length < 2) {
      setError('Add at least 2 different options');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        question: question.trim(),
        options: cleanedOptions,
        allowMultipleAnswers: allowMultiple,
      });
      reset();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not create poll'));
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={close}
    >
      <View
        style={[
          styles.root,
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 },
        ]}
      >
        <GlassBackdrop />
        <View style={styles.header}>
          <Pressable onPress={close} hitSlop={10} accessibilityLabel="Close">
            <AppIcon name="close" size={22} color={colors.text} />
          </Pressable>
          <Text style={styles.title}>Create poll</Text>
          <Pressable
            onPress={() => void send()}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityLabel="Send poll"
          >
            {busy ? (
              <ActivityIndicator color={colors.chrome} />
            ) : (
              <Text style={[styles.send, !canSend && styles.sendDisabled]}>
                Send
              </Text>
            )}
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.label}>Question</Text>
          <TextInput
            style={styles.input}
            value={question}
            onChangeText={setQuestion}
            placeholder="Ask a question"
            placeholderTextColor={colors.textDim}
            maxLength={200}
          />

          <Text style={styles.label}>Options</Text>
          {options.map((opt, i) => (
            <View key={`opt-${i}`} style={styles.optionRow}>
              <TextInput
                style={[styles.input, styles.optionInput]}
                value={opt}
                onChangeText={(t) => {
                  const next = [...options];
                  next[i] = t;
                  setOptions(next);
                }}
                placeholder={`Option ${i + 1}`}
                placeholderTextColor={colors.textDim}
                maxLength={100}
              />
              {options.length > 2 ? (
                <Pressable
                  onPress={() =>
                    setOptions(options.filter((_, idx) => idx !== i))
                  }
                  hitSlop={8}
                  accessibilityLabel="Remove option"
                >
                  <AppIcon name="trash-outline" size={18} color={colors.danger} />
                </Pressable>
              ) : null}
            </View>
          ))}
          {options.length < 12 ? (
            <Pressable
              style={styles.addOpt}
              onPress={() => setOptions([...options, ''])}
            >
              <AppIcon name="add-circle-outline" size={18} color={colors.link} />
              <Text style={styles.addOptText}>Add option</Text>
            </Pressable>
          ) : null}

          <View style={styles.switchRow}>
            <View style={styles.switchCopy}>
              <Text style={styles.switchTitle}>Allow multiple answers</Text>
              <Text style={styles.switchHint}>
                People can pick more than one option
              </Text>
            </View>
            <Switch
              value={allowMultiple}
              onValueChange={setAllowMultiple}
              trackColor={{ true: colors.chrome, false: colors.border }}
            />
          </View>

          {!busy &&
          options.map((o) => o.trim()).filter(Boolean).length >= 2 &&
          cleanedOptions.length < 2 ? (
            <Text style={styles.error}>
              Options must be different from each other
            </Text>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

function composerStyles(c: ThemeColors) {
  return {
    root: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      paddingHorizontal: 16,
      paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    title: {
      color: c.text,
      fontSize: 17,
      fontWeight: '700' as const,
    },
    send: {
      color: c.chrome,
      fontSize: 16,
      fontWeight: '800' as const,
    },
    sendDisabled: { opacity: 0.35 },
    body: { padding: 16, gap: 10 },
    label: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      letterSpacing: 0.04,
      textTransform: 'uppercase' as const,
      marginTop: 8,
    },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 12,
      color: c.text,
      fontSize: 15,
      backgroundColor: c.surface,
    },
    optionRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
    },
    optionInput: { flex: 1 },
    addOpt: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      paddingVertical: 8,
    },
    addOptText: {
      color: c.link,
      fontSize: 14,
      fontWeight: '700' as const,
    },
    switchRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      marginTop: 16,
      paddingVertical: 8,
    },
    switchCopy: { flex: 1 },
    switchTitle: {
      color: c.text,
      fontSize: 15,
      fontWeight: '700' as const,
    },
    switchHint: {
      color: c.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    error: {
      color: c.danger,
      fontSize: 13,
      marginTop: 8,
    },
  };
}
