import { UsernameSchema, type Locale } from '@lumen/contracts';
import { Button, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { recoveryApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { CaptureFlow, FULL_CAPTURE } from '@/features/kyc/CaptureFlow';
import { AuthScreen } from '@/shell/AuthScreen';
import { recoveryStorage } from '@/state/tokenStorage';

/** Recuperar con verificación de identidad: nombre de usuario, documento y selfie. */
export default function RecuperarIdentidad() {
  const { t, i18n } = useTranslation();
  const [username, setUsername] = useState('');
  const [recoveryId, setRecoveryId] = useState<string | null>(null);
  const start = useAction(async () => {
    const started = await recoveryApi.start(username.trim().toLowerCase());
    setRecoveryId(started.recoveryId);
  });

  if (recoveryId)
    return (
      <CaptureFlow
        steps={FULL_CAPTURE}
        onComplete={async () => {
          const { status } = await recoveryApi.verify(recoveryId, i18n.language as Locale);
          // Una que no sale adelante no pisa la que ya estaba esperando en este móvil.
          if (status === 'waiting' || !(await recoveryStorage.load()))
            await recoveryStorage.save({ recoveryId });
          router.replace('/recuperar/espera');
        }}
      />
    );

  return (
    <AuthScreen
      title={t('safety.recoverIdentity')}
      footer={
        <Button
          label={t('common.continue')}
          block
          disabled={!UsernameSchema.safeParse(username.trim().toLowerCase()).success}
          loading={start.busy}
          onPress={() => void start.run()}
        />
      }
    >
      <TextField
        label={t('safety.recoverUsername')}
        value={username}
        onChangeText={setUsername}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect={false}
        help={t('safety.recoverUsernameHelp')}
        error={start.error ?? undefined}
      />
    </AuthScreen>
  );
}
