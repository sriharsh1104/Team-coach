import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChatPoll } from '../../api/types';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useTheme } from '../../theme/ThemeContext';

type Props = {
  poll: ChatPoll;
  isMine: boolean;
  /** True once the viewer has voted at least once (or always show counts). */
  onVote: (optionId: string) => Promise<void>;
};

/**
 * WhatsApp-style poll card inside a chat bubble — tap an option to vote
 * (or change vote). Counts / % show after the viewer has voted.
 */
export function PollMessageCard({ poll, isMine, onVote }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(pollStyles);
  const [busyId, setBusyId] = useState<string | null>(null);
  const hasVoted = poll.options.some((o) => o.votedByMe);
  const total = Math.max(1, poll.totalVotes);

  const vote = async (optionId: string) => {
    if (busyId) return;
    setBusyId(optionId);
    try {
      await onVote(optionId);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={[styles.question, isMine && styles.questionMine]}>
        {poll.question}
      </Text>
      {poll.allowMultipleAnswers ? (
        <Text style={[styles.hint, isMine && styles.hintMine]}>
          Select one or more
        </Text>
      ) : null}
      {poll.options.map((opt) => {
        const pct = hasVoted
          ? Math.round((opt.voteCount / total) * 100)
          : 0;
        return (
          <Pressable
            key={opt.id}
            style={[
              styles.option,
              isMine && styles.optionMine,
              opt.votedByMe && styles.optionSelected,
            ]}
            onPress={() => void vote(opt.id)}
            disabled={!!busyId}
            accessibilityRole="button"
            accessibilityLabel={`${opt.text}${hasVoted ? `, ${opt.voteCount} votes` : ''}`}
          >
            {hasVoted ? (
              <View
                style={[
                  styles.fill,
                  {
                    width: `${pct}%`,
                    backgroundColor: isMine
                      ? 'rgba(0,0,0,0.12)'
                      : `${colors.chrome}33`,
                  },
                ]}
              />
            ) : null}
            <View style={styles.optionRow}>
              <View
                style={[
                  styles.radio,
                  isMine && styles.radioMine,
                  opt.votedByMe && {
                    borderColor: colors.chrome,
                    backgroundColor: colors.chrome,
                  },
                ]}
              />
              <Text
                style={[styles.optionText, isMine && styles.optionTextMine]}
                numberOfLines={2}
              >
                {opt.text}
              </Text>
              {busyId === opt.id ? (
                <ActivityIndicator size="small" color={colors.chrome} />
              ) : hasVoted ? (
                <Text style={[styles.pct, isMine && styles.pctMine]}>
                  {pct}%
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
      <Text style={[styles.footer, isMine && styles.footerMine]}>
        {poll.totalVotes === 0
          ? 'No votes yet'
          : `${poll.totalVotes} vote${poll.totalVotes === 1 ? '' : 's'}`}
      </Text>
    </View>
  );
}

function pollStyles(c: ThemeColors) {
  return {
    card: {
      minWidth: 200,
      marginBottom: 4,
      gap: 6,
    },
    question: {
      color: c.text,
      fontSize: 15,
      fontWeight: '700' as const,
      marginBottom: 2,
    },
    questionMine: {
      color: c.chromeInk,
    },
    hint: {
      color: c.textMuted,
      fontSize: 11,
      marginBottom: 2,
    },
    hintMine: {
      color: 'rgba(0,0,0,0.55)',
    },
    option: {
      borderRadius: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'rgba(255,255,255,0.14)',
      overflow: 'hidden' as const,
      position: 'relative' as const,
    },
    optionMine: {
      borderColor: 'rgba(0,0,0,0.18)',
    },
    optionSelected: {
      borderColor: c.chrome,
    },
    fill: {
      position: 'absolute' as const,
      left: 0,
      top: 0,
      bottom: 0,
    },
    optionRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
      paddingVertical: 10,
      paddingHorizontal: 10,
    },
    radio: {
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: c.textMuted,
    },
    radioMine: {
      borderColor: 'rgba(0,0,0,0.45)',
    },
    optionText: {
      flex: 1,
      color: c.text,
      fontSize: 14,
      fontWeight: '600' as const,
    },
    optionTextMine: {
      color: c.chromeInk,
    },
    pct: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      minWidth: 36,
      textAlign: 'right' as const,
    },
    pctMine: {
      color: 'rgba(0,0,0,0.55)',
    },
    footer: {
      color: c.textMuted,
      fontSize: 11,
      marginTop: 2,
    },
    footerMine: {
      color: 'rgba(0,0,0,0.5)',
    },
  };
}
