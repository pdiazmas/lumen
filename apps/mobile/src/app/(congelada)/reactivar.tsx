import { SecondFactorPasswordSchema, type UnfreezeRequest } from '@lumen/contracts';
import { Button, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi, authApi } from '@/api/identity';
import { passkeysSupported, signWithPasskey } from '@/api/passkeys';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { CaptureFlow } from '@/features/kyc/CaptureFlow';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

/** Reactivar la cuenta (NUC-25): primero un selfie nuevo y después la passkey o la contraseña. */
export default function Reactivar() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [password, setPassword] = useState('');

  const takeSelfie = async () => {
    const { sessionId } = await accountApi.startVerification();
    const { verification } = await accountApi.completeVerification(sessionId);
    if (verification !== 'approved') throw new Error('Selfie no aprobado');
    setSelfie(sessionId);
  };
  const unfreeze = useAction(async (proof: UnfreezeRequest['proof']) => {
    await safetyApi.unfreeze({ verificationSessionId: selfie!, proof });
    useSession.getState().setAccount(await accountApi.me());
    router.replace('/inicio');
  });
  const withPasskey = async () => {
    const { challengeId, options } = await authApi.passkeyOptions();
    const response = { ...(await signWithPasskey(options)) };
    await unfreeze.run({ kind: 'passkey', challengeId, response });
  };

  if (!selfie) return <CaptureFlow steps={['selfie']} onComplete={takeSelfie} />;

  const canPasskey = passkeysSupported() && (account?.passkeys ?? 0) > 0;
  const canPassword = !!account?.secondFactor;
  return (
    <Screen
      header={<ScreenHeader title={t('safety.proofTitle')} leading={<BackButton />} />}
      footer={
        <>
          {canPasskey ? (
            <Button
              label={t('safety.usePasskey')}
              icon="huella"
              block
              loading={unfreeze.busy}
              onPress={() => void withPasskey()}
            />
          ) : null}
          {canPassword ? (
            <Button
              label={t('safety.reactivateTitle')}
              variant={canPasskey ? 'secondary' : 'primary'}
              block
              disabled={!SecondFactorPasswordSchema.safeParse(password).success}
              loading={unfreeze.busy}
              onPress={() => void unfreeze.run({ kind: 'password', password })}
            />
          ) : null}
        </>
      }
    >
      <Text tone="inkMuted">
        {canPasskey || canPassword ? t('safety.proofText') : t('safety.noProof')}
      </Text>
      {canPassword ? (
        <TextField
          label={t('auth.password')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
        />
      ) : null}
      {unfreeze.error ? (
        <Text variant="bodySm" tone="danger">
          {unfreeze.error}
        </Text>
      ) : null}
    </Screen>
  );
}
