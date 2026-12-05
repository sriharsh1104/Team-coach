import React, { useEffect, useState } from 'react';
import {
  Alert,
  Text,
  TextInput,
  View,
  StyleSheet,
} from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as orgApi from '../api/org';
import { PendingOrgCreation } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { OrgSetupStackParamList } from '../navigation/types';
import { useSharedStyles } from './shared';
import { FormScreen } from './FormScreen';
import { ButtonLabel } from '../ui/ButtonLabel';
import { SoftPressable } from '../ui/SoftPressable';
import { AuthBackButton } from '../ui/AuthBackButton';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { emitToast } from '../ui/toastBus';
import { GAME_OPTIONS, ProfileGameId } from '../api/profileGames';

type Props = NativeStackScreenProps<OrgSetupStackParamList, 'CreateOrg'>;

type LogoPick = {
  uri: string;
  fileName: string;
  mimeType: string;
};

export function CreateOrgScreen({ navigation }: Props) {
  const shared = useSharedStyles();
  const { colors } = useTheme();
  const {
    setOrg,
    pendingOrgCreation,
    setPendingOrgCreation,
    refreshUser,
  } = useAuth();
  const styles = useThemedStyles(createOrgStyles);
  const [name, setName] = useState('');
  const [game, setGame] = useState<ProfileGameId>('FREE_FIRE');
  const [freeFireGuildId, setFreeFireGuildId] = useState('');
  const [logo, setLogo] = useState<LogoPick | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // If bootstrap already found a pending request, show that instead of the form.
  const waiting = pendingOrgCreation;

  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => {
      void refreshUser().catch(() => undefined);
    }, 15_000);
    return () => clearInterval(id);
  }, [waiting, refreshUser]);

  const onPickLogo = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', 'Allow gallery access to set a logo.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.9,
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setLogo({
      uri: asset.uri,
      fileName: asset.fileName ?? `org-logo-${Date.now()}.jpg`,
      mimeType: asset.mimeType ?? 'image/jpeg',
    });
  };

  const uploadLogoAfterCreate = async (
    mode: 'pending' | 'owner',
    pick: LogoPick,
  ) => {
    try {
      if (mode === 'pending') {
        await orgApi.uploadPendingOrgLogo(pick);
      } else {
        await orgApi.uploadOwnerDefaultLogo(pick);
      }
    } catch {
      emitToast('Org created, but logo upload failed — set it in chat settings');
    }
  };

  const onSubmit = async () => {
    setIsSubmitting(true);
    try {
      const result = await orgApi.createOrg(name.trim(), {
        game,
        freeFireGuildId:
          game === 'FREE_FIRE' ? freeFireGuildId.trim() || undefined : undefined,
      });
      if (orgApi.isOrgCreationPending(result)) {
        const pending: PendingOrgCreation = {
          id: result.id,
          name: result.name,
          game: result.game,
          freeFireGuildId: result.freeFireGuildId,
          status: result.status,
          createdAt: result.createdAt,
        };
        setPendingOrgCreation(pending);
        if (logo) {
          await uploadLogoAfterCreate('pending', logo);
          emitToast('Request sent with logo — waiting for admin approval');
        } else {
          emitToast('Request sent — waiting for admin approval');
        }
        return;
      }
      // Test / unexpected direct create — keep prior continue path.
      setOrg({
        id: result.id,
        name: result.name,
        role: result.myRole,
        isOwner: result.isOwner,
      });
      if (logo) {
        await uploadLogoAfterCreate('owner', logo);
      }
    } catch {
      // API message is shown by the global axios → toaster interceptor.
    } finally {
      setIsSubmitting(false);
    }
  };

  const onCheckStatus = async () => {
    setIsRefreshing(true);
    try {
      await refreshUser();
    } finally {
      setIsRefreshing(false);
    }
  };

  if (waiting) {
    return (
      <FormScreen>
        <AuthBackButton onPress={() => navigation.navigate('OrgChoice')} />
        <Text style={shared.title}>Request pending</Text>
        <Text
          style={{
            color: colors.textMuted,
            textAlign: 'center',
            marginBottom: 16,
          }}
        >
          “{waiting.name}” was sent to a platform admin. If they approve, your
          org goes live. If they reject, this account will be banned.
        </Text>
        <SoftPressable
          style={[shared.button, isRefreshing && shared.buttonDisabled]}
          disabled={isRefreshing}
          onPress={() => void onCheckStatus()}
          pressScale={0.98}
        >
          <ButtonLabel icon="refresh">
            {isRefreshing ? 'Checking…' : 'Check status'}
          </ButtonLabel>
        </SoftPressable>
      </FormScreen>
    );
  }

  return (
    <FormScreen>
      <AuthBackButton onPress={() => navigation.navigate('OrgChoice')} />
      <Text style={shared.title}>Create a Org</Text>
      <Text
        style={{
          color: colors.textMuted,
          textAlign: 'center',
          marginBottom: 16,
        }}
      >
        Submit for admin approval. Optional logo becomes the default for Team,
        Guild, and Organization chat — you can change each one later.
      </Text>

      <SoftPressable
        style={styles.logoPicker}
        onPress={() => void onPickLogo()}
        pressScale={0.97}
        accessibilityRole="button"
        accessibilityLabel={logo ? 'Change org logo' : 'Add org logo'}
      >
        <View style={styles.logoCircle}>
          {logo ? (
            <Image
              source={{ uri: logo.uri }}
              style={staticStyles.logoImg}
              contentFit="cover"
            />
          ) : (
            <Text style={styles.logoPlaceholder}>
              {(name.trim()[0] ?? '+').toUpperCase()}
            </Text>
          )}
        </View>
        <Text style={styles.logoHint}>
          {logo ? 'Change Logo' : 'Add Logo (optional)'}
        </Text>
      </SoftPressable>
      {logo ? (
        <SoftPressable
          onPress={() => setLogo(null)}
          pressScale={0.98}
          accessibilityRole="button"
          accessibilityLabel="Remove logo"
        >
          <Text style={styles.removeLogo}>Remove Logo</Text>
        </SoftPressable>
      ) : null}

      <TextInput
        style={shared.input}
        placeholder="Org / team name"
        placeholderTextColor={colors.textDim}
        value={name}
        onChangeText={setName}
      />
      <Text style={styles.gameLabel}>Game</Text>
      <View style={styles.gameRow}>
        {GAME_OPTIONS.map((opt) => {
          const active = opt.id === game;
          return (
            <SoftPressable
              key={opt.id}
              style={[
                styles.gameChip,
                active && {
                  backgroundColor: colors.chrome,
                  borderColor: colors.chrome,
                },
              ]}
              onPress={() => setGame(opt.id)}
              pressScale={0.96}
              accessibilityRole="button"
              accessibilityLabel={`${opt.label} org`}
            >
              <Text
                style={[
                  styles.gameChipText,
                  active && { color: colors.chromeInk },
                ]}
              >
                {opt.label}
              </Text>
            </SoftPressable>
          );
        })}
      </View>
      {game === 'FREE_FIRE' ? (
        <TextInput
          style={shared.input}
          placeholder="Free Fire guild ID (optional)"
          placeholderTextColor={colors.textDim}
          value={freeFireGuildId}
          onChangeText={(t) => setFreeFireGuildId(t.replace(/\D/g, ''))}
          keyboardType="number-pad"
          accessibilityLabel="Free Fire guild ID, optional"
        />
      ) : null}
      <SoftPressable
        style={[
          shared.button,
          (isSubmitting || !name.trim()) && shared.buttonDisabled,
        ]}
        disabled={isSubmitting || !name.trim()}
        onPress={() => void onSubmit()}
        pressScale={0.98}
      >
        <ButtonLabel icon="add-circle">
          {isSubmitting ? 'Submitting…' : 'Request Org'}
        </ButtonLabel>
      </SoftPressable>
    </FormScreen>
  );
}

const staticStyles = StyleSheet.create({
  logoImg: { width: '100%', height: '100%' },
});

function createOrgStyles(c: ThemeColors) {
  return {
    gameLabel: {
      color: c.textDim,
      fontSize: 11,
      fontWeight: '800' as const,
      letterSpacing: 1,
      textTransform: 'uppercase' as const,
      marginTop: 4,
    },
    gameRow: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      gap: 8,
      marginBottom: 8,
    },
    gameChip: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: c.surface,
    },
    gameChipText: {
      color: c.text,
      fontSize: 13,
      fontWeight: '700' as const,
    },
    logoPicker: {
      alignItems: 'center' as const,
      marginBottom: 8,
    },
    logoCircle: {
      width: 88,
      height: 88,
      borderRadius: 44,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      overflow: 'hidden' as const,
    },
    logoPlaceholder: {
      color: c.textDim,
      fontSize: 28,
      fontWeight: '800' as const,
    },
    logoHint: {
      marginTop: 8,
      color: c.textMuted,
      fontSize: 13,
      fontWeight: '600' as const,
    },
    removeLogo: {
      color: c.danger,
      textAlign: 'center' as const,
      marginBottom: 8,
      fontWeight: '600' as const,
    },
  };
}
