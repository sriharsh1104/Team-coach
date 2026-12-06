import React, { useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as orgApi from '../api/org';
import * as usersApi from '../api/users';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { OrgSetupStackParamList } from '../navigation/types';
import { useSharedStyles } from './shared';
import { FormScreen } from './FormScreen';
import { ButtonLabel } from '../ui/ButtonLabel';
import { SoftPressable } from '../ui/SoftPressable';
import { AuthBackButton } from '../ui/AuthBackButton';
import { inviteToJoinInput, takePendingInvite, usePendingInvite } from '../invite/inviteLinks';
import {
  GAME_OPTIONS,
  gameLabel,
  ProfileGameId,
} from '../api/profileGames';

type Props = NativeStackScreenProps<OrgSetupStackParamList, 'JoinOrg'>;

const CODE_LENGTH = 8;

function extractInviteRef(raw: string): string | undefined {
  const match = raw.trim().match(/[?&]ref=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

function isRosterInvite(raw: string): boolean {
  return /[?&]seat=roster(?:&|$)/.test(raw.trim());
}

export function JoinOrgScreen({ navigation }: Props) {
  const shared = useSharedStyles();
  const { colors } = useTheme();
  const { setGuild, setOrg, refreshOrg } = useAuth();
  const [orgCode, setOrgCode] = useState('');
  const [game, setGame] = useState<ProfileGameId>('FREE_FIRE');
  const [gameLocked, setGameLocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void usersApi
      .getMyProfile()
      .then((profile) => {
        if (cancelled) return;
        const primary = profile.primaryGame;
        if (
          primary === 'FREE_FIRE' ||
          primary === 'BGMI' ||
          primary === 'MOBILE_LEGENDS' ||
          primary === 'LOL'
        ) {
          setGame(primary);
          setGameLocked(true);
        }
      })
      .catch(() => {
        /* join still works with Free Fire default */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const onSubmit = async (override?: string) => {
    setIsSubmitting(true);
    try {
      const trimmed = (override ?? orgCode).trim();
      const looksLikeCode =
        trimmed.length === CODE_LENGTH && !/[/:.]/.test(trimmed);
      const invitedByUserId = extractInviteRef(trimmed);
      const rosterSeat = isRosterInvite(trimmed);

      if (rosterSeat) {
        const joined = await orgApi.joinOrg(
          looksLikeCode
            ? { rosterCode: trimmed.toUpperCase(), game }
            : { referralToken: trimmed, game },
        );
        setOrg({
          id: joined.id,
          name: joined.name,
          role: joined.myRole,
          isOwner: joined.isOwner,
        });
        setGuild({ id: joined.id, name: joined.name, role: 'MEMBER' });
        await refreshOrg();
        return;
      }

      if (looksLikeCode) {
        // Typed code: try guild first, then roster (codes are distinct).
        try {
          const joined = await orgApi.joinGuild({
            orgCode: trimmed.toUpperCase(),
            game,
          });
          setGuild({ id: joined.id, name: joined.name, role: joined.role });
          await refreshOrg();
          return;
        } catch (err: unknown) {
          const status = (err as { response?: { status?: number } })?.response
            ?.status;
          if (status !== 404) throw err;
          const joined = await orgApi.joinOrg({
            rosterCode: trimmed.toUpperCase(),
            game,
          });
          setOrg({
            id: joined.id,
            name: joined.name,
            role: joined.myRole,
            isOwner: joined.isOwner,
          });
          setGuild({ id: joined.id, name: joined.name, role: 'MEMBER' });
          await refreshOrg();
          return;
        }
      }

      const joined = await orgApi.joinGuild({
        referralToken: trimmed,
        invitedByUserId,
        game,
      });
      setGuild({ id: joined.id, name: joined.name, role: joined.role });
      // Confirm /me so RootNavigator leaves OrgChoice for GuildHome.
      await refreshOrg();
    } catch {
      // API message is shown by the global axios → toaster interceptor.
    } finally {
      setIsSubmitting(false);
    }
  };

  // An invite link the user tapped (or that arrived before sign-in): fill it
  // in and join straight away — no copy/paste.
  const pendingInvite = usePendingInvite();
  const autoJoined = useRef(false);
  useEffect(() => {
    if (!pendingInvite || autoJoined.current) return;
    autoJoined.current = true;
    const invite = takePendingInvite();
    if (!invite) {
      autoJoined.current = false;
      return;
    }
    const input = inviteToJoinInput(invite);
    setOrgCode(input);
    void onSubmit(input).finally(() => {
      autoJoined.current = false;
    });
    // onSubmit closes over setters only; run once per arriving invite.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInvite]);

  return (
    <FormScreen>
      <AuthBackButton onPress={() => navigation.navigate('OrgChoice')} />
      <Text style={shared.title}>Join with invite</Text>
      <Text style={{ textAlign: 'center', color: '#9aa0a6', marginBottom: 16 }}>
        Paste a guild or roster invite link, or enter the matching code.
        Already registered users can join without signing up again.
      </Text>
      <TextInput
        style={shared.input}
        placeholder="Code or invite link"
        placeholderTextColor="#8b8f97"
        autoCapitalize="none"
        value={orgCode}
        onChangeText={setOrgCode}
      />
      <Text style={{ color: '#9aa0a6', fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>
        Joining as
      </Text>
      {gameLocked ? (
        <Text style={{ color: colors.textMuted, marginBottom: 12, fontSize: 14 }}>
          {gameLabel(game)} (locked from your profile — ask the owner to change it)
        </Text>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {GAME_OPTIONS.map((opt) => {
            const active = opt.id === game;
            return (
              <SoftPressable
                key={opt.id}
                style={{
                  paddingVertical: 8,
                  paddingHorizontal: 14,
                  borderRadius: 20,
                  borderWidth: 1,
                  borderColor: active ? colors.chrome : colors.border,
                  backgroundColor: active ? colors.chrome : colors.surface,
                }}
                onPress={() => setGame(opt.id)}
                pressScale={0.96}
                accessibilityRole="button"
                accessibilityLabel={`Join as ${opt.label}`}
              >
                <Text style={{ color: active ? colors.chromeInk : colors.text, fontWeight: '600', fontSize: 14 }}>
                  {opt.label}
                </Text>
              </SoftPressable>
            );
          })}
        </View>
      )}
      <SoftPressable
        style={[
          shared.button,
          (isSubmitting || !orgCode) && shared.buttonDisabled,
        ]}
        disabled={isSubmitting || !orgCode}
        onPress={() => void onSubmit()}
        pressScale={0.98}
      >
        <ButtonLabel icon="enter">Join</ButtonLabel>
      </SoftPressable>
    </FormScreen>
  );
}
