import { DisplayNameSchema, UsernameSchema } from '@lumen/contracts';
import { Button, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { refreshAccount } from '@/api/refreshAccount';
import { signOutHere } from '@/api/signOutHere';
import { useAction } from '@/api/useAction';
import { afterUsername, goToStep, ONBOARDING_STEPS } from '@/features/access/onboarding';
import { AuthScreen } from '@/shell/AuthScreen';

/** `unchecked`: no se ha podido preguntar; se deja seguir porque el servidor lo mira al guardar. */
type Availability = 'unknown' | 'available' | 'taken' | 'invalid' | 'unchecked';

/** Comprueba la disponibilidad mientras se escribe, con una pausa para no saturar al servidor. */
function useAvailability(username: string): Availability {
  const [state, setState] = useState<Availability>('unknown');
  useEffect(() => {
    if (!UsernameSchema.safeParse(username).success) {
      setState(username ? 'invalid' : 'unknown');
      return;
    }
    setState('unknown');
    let current = true;
    const timer = setTimeout(() => {
      accountApi
        .usernameAvailable(username)
        .then((r) => current && setState(r.available ? 'available' : 'taken'))
        .catch(() => current && setState('unchecked'));
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [username]);
  return state;
}

/** Elige tu nombre de usuario (m-nuc-usuario, NUC-02). */
export default function Usuario() {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const availability = useAvailability(username.trim().toLowerCase());
  const ready =
    (availability === 'available' || availability === 'unchecked') &&
    DisplayNameSchema.safeParse(displayName).success;

  const { run, busy, error, errorCode } = useAction(async () => {
    await accountApi.setUsername({
      username: username.trim().toLowerCase(),
      displayName: displayName.trim(),
    });
    await refreshAccount();
    await goToStep(afterUsername());
  });

  const leave = useAction(async () => {
    await signOutHere();
    router.replace('/');
  });

  const feedback: Record<Availability, { help?: string; error?: string }> = {
    unknown: { help: t('auth.usernameRules') },
    available: { help: t('auth.usernameAvailable') },
    taken: { error: t('auth.usernameTaken') },
    invalid: { error: t('auth.usernameRules') },
    unchecked: { help: t('auth.usernameUnchecked') },
  };
  const { help, error: availabilityError } = feedback[availability];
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
          disabled={!ready}
          loading={busy}
          onPress={() => void run()}
        />
      }
    >
      <Text tone="inkMuted">{t('auth.usernameIntro')}</Text>
      <TextField
        label={t('auth.usernameLabel')}
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        help={help}
        error={availabilityError ?? (nameRejected ? undefined : (error ?? undefined))}
        autoComplete="username"
        placeholder="martasoler"
      />
      <TextField
        label={t('auth.displayName')}
        value={displayName}
        onChangeText={setDisplayName}
        autoComplete="name"
        error={nameRejected ? t('auth.displayNameRejected') : undefined}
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
