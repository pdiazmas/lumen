import { SetUsernameRequestSchema, type SetUsernameRequest } from '@lumen/contracts';
import { Button, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { refreshAccount } from '@/api/refreshAccount';
import { signOutHere } from '@/api/signOutHere';
import { useAction } from '@/api/useAction';
import { afterUsername, goToStep, ONBOARDING_STEPS } from '@/features/access/onboarding';
import { UsernameField, useAvailability } from '@/features/access/UsernameField';
import { AuthScreen } from '@/shell/AuthScreen';
import { useCheckedForm } from '@/shell/useCheckedForm';

/** Elige tu nombre de usuario (m-nuc-usuario, NUC-02). */
export default function Usuario() {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const availability = useAvailability(username.trim().toLowerCase());
  const { errorOf, refOf, submit } = useCheckedForm(SetUsernameRequestSchema, {
    username: username.trim().toLowerCase(),
    displayName: displayName.trim(),
  });

  const { run, busy, error, errorCode } = useAction(async (body: SetUsernameRequest) => {
    await accountApi.setUsername(body);
    await refreshAccount();
    await goToStep(afterUsername());
  });

  const leave = useAction(async () => {
    await signOutHere();
    router.replace('/');
  });

  // El usuario ya está comprobado: lo que el servidor puede rechazar es el nombre visible.
  const nameRejected = errorCode === 'VALIDATION_FAILED';

  return (
    <AuthScreen
      root
      title={t('auth.usernameTitle')}
      step={{ current: 1, total: ONBOARDING_STEPS }}
      footer={
        <Button
          label={t('common.continue')}
          block
          loading={busy}
          // Ocupado ya se ve en su campo; sin comprobar aún, lo mira el servidor al guardar.
          onPress={availability === 'taken' ? undefined : submit((body) => void run(body))}
        />
      }
    >
      <Text tone="inkMuted">{t('auth.usernameIntro')}</Text>
      <UsernameField
        ref={refOf('username')}
        value={username}
        onChangeText={setUsername}
        availability={availability}
        error={
          errorOf('username', t('auth.usernameRules')) ??
          (nameRejected ? undefined : (error ?? undefined))
        }
      />
      <TextField
        ref={refOf('displayName')}
        testID="campo-nombre"
        label={t('auth.displayName')}
        value={displayName}
        onChangeText={setDisplayName}
        autoComplete="name"
        error={
          errorOf('displayName', t('auth.displayNameMissing')) ??
          (nameRejected ? t('auth.displayNameRejected') : undefined)
        }
        placeholder="Marta Soler"
      />
      {/* Quien se ha equivocado de cuenta o no quiere seguir no se queda encerrado aquí. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <Button
          label={t('support.title')}
          variant="ghost"
          small
          onPress={() => router.push('/ayuda')}
        />
        <Button
          label={t('settings.signOut')}
          variant="ghost"
          small
          onPress={() => void leave.run()}
        />
        <Button
          label={t('privacy.delete')}
          variant="ghost"
          small
          onPress={() => router.push('/privacidad/borrar')}
        />
      </View>
    </AuthScreen>
  );
}
