import { DisplayNameSchema, UsernameSchema } from '@lumen/contracts';
import { Button, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { afterUsername, ONBOARDING_STEPS } from '@/features/access/onboarding';
import { AuthScreen } from '@/shell/AuthScreen';
import { useSession } from '@/state/session';

type Availability = 'unknown' | 'available' | 'taken' | 'invalid';

/** Comprueba la disponibilidad mientras se escribe, con una pausa para no saturar al servidor. */
function useAvailability(username: string): Availability {
  const [state, setState] = useState<Availability>('unknown');
  useEffect(() => {
    if (!UsernameSchema.safeParse(username).success) {
      setState(username ? 'invalid' : 'unknown');
      return;
    }
    const timer = setTimeout(() => {
      accountApi
        .usernameAvailable(username)
        .then((r) => setState(r.available ? 'available' : 'taken'))
        .catch(() => setState('unknown'));
    }, 400);
    return () => clearTimeout(timer);
  }, [username]);
  return state;
}

/** Elige tu nombre de usuario (m-nuc-usuario, NUC-02). */
export default function Usuario() {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const availability = useAvailability(username.trim().toLowerCase());
  const ready = availability === 'available' && DisplayNameSchema.safeParse(displayName).success;

  const { run, busy, error } = useAction(async () => {
    await accountApi.setUsername({
      username: username.trim().toLowerCase(),
      displayName: displayName.trim(),
    });
    useSession.getState().setAccount(await accountApi.me());
    router.replace(afterUsername());
  });

  const feedback: Record<Availability, { help?: string; error?: string }> = {
    unknown: { help: t('auth.usernameRules') },
    available: { help: t('auth.usernameAvailable') },
    taken: { error: t('auth.usernameTaken') },
    invalid: { error: t('auth.usernameRules') },
  };
  const { help, error: availabilityError } = feedback[availability];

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
        error={availabilityError ?? error ?? undefined}
        placeholder="martasoler"
      />
      <TextField
        label={t('auth.displayName')}
        value={displayName}
        onChangeText={setDisplayName}
        autoComplete="name"
        placeholder="Marta Soler"
      />
    </AuthScreen>
  );
}
