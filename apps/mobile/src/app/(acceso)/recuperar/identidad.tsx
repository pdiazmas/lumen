import { RecoveryStartRequestSchema, type Locale } from '@lumen/contracts';
import { Button, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { recoveryApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { CaptureFlow, FULL_CAPTURE } from '@/features/kyc/CaptureFlow';
import { AuthScreen } from '@/shell/AuthScreen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { useAccessFlow } from '@/state/accessFlow';
import { recoveryStorage } from '@/state/tokenStorage';

/** Como se escribe en la app (`@marta`) también vale. */
const plain = (typed: string) => typed.replace(/[@\s]/g, '').toLowerCase();

/** Recuperar con verificación de identidad: nombre de usuario, documento y selfie. */
export default function RecuperarIdentidad() {
  const { t, i18n } = useTranslation();
  const { username, setUsername } = useAccessFlow();
  const [recoveryId, setRecoveryId] = useState<string | null>(null);
  const { errorOf, refOf, submit } = useCheckedForm(RecoveryStartRequestSchema, {
    username: plain(username),
  });
  const start = useAction(async () => {
    const started = await recoveryApi.start(plain(username));
    setRecoveryId(started.recoveryId);
  });

  if (recoveryId)
    return (
      <CaptureFlow
        steps={FULL_CAPTURE}
        onBack={() => setRecoveryId(null)}
        messages={{ DELIVERY_FAILED: 'safety.recoverNotTold' }}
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
          loading={start.busy}
          onPress={submit(() => void start.run())}
        />
      }
    >
      <TextField
        ref={refOf('username')}
        label={t('safety.recoverUsername')}
        value={username}
        onChangeText={setUsername}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect={false}
        help={t('safety.recoverUsernameHelp')}
        error={errorOf('username', t('auth.usernameRules')) ?? start.error ?? undefined}
      />
    </AuthScreen>
  );
}
