import { SecondFactorPasswordSchema, type UnfreezeRequest } from '@lumen/contracts';
import { Button, StatusText, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi, authApi } from '@/api/identity';
import { passkeysSupported, signWithPasskey } from '@/api/passkeys';
import { refreshAccount } from '@/api/refreshAccount';
import { safetyApi } from '@/api/safety';
import { signOutHere } from '@/api/signOutHere';
import { useAction } from '@/api/useAction';
import { CaptureFlow } from '@/features/kyc/CaptureFlow';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

/** Reactivar la cuenta (NUC-25): primero un selfie nuevo y después la passkey o la contraseña. */
export default function Reactivar() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [recovering, setRecovering] = useState(false);

  const takeSelfie = async () => {
    const { sessionId } = await accountApi.startVerification();
    const { verification } = await accountApi.completeVerification(sessionId);
    if (verification !== 'approved') throw new Error('Selfie no aprobado');
    setSelfie(sessionId);
  };
  const passkeyProof = async (): Promise<UnfreezeRequest['proof']> => {
    const { challengeId, options } = await authApi.passkeyOptions();
    return { kind: 'passkey', challengeId, response: { ...(await signWithPasskey(options)) } };
  };
  const unfreeze = useAction(
    async (kind: 'passkey' | 'password') => {
      const proof = kind === 'passkey' ? await passkeyProof() : { kind, password };
      await safetyApi.unfreeze({ verificationSessionId: selfie ?? '', proof });
      await refreshAccount();
      router.replace('/inicio');
    },
    { INVALID_CREDENTIALS: 'auth.invalidPassword' },
  );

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
              onPress={() => void unfreeze.run('passkey')}
            />
          ) : null}
          {canPassword ? (
            <Button
              label={t('safety.reactivateTitle')}
              variant={canPasskey ? 'secondary' : 'primary'}
              block
              disabled={!SecondFactorPasswordSchema.safeParse(password).success}
              loading={unfreeze.busy}
              onPress={() => void unfreeze.run('password')}
            />
          ) : null}
          {/* La passkey puede estar en el móvil perdido, y la contraseña olvidada: siempre hay salida. */}
          <Button
            label={t('safety.noProofAction')}
            variant={canPasskey || canPassword ? 'ghost' : 'primary'}
            block
            onPress={() => setRecovering(true)}
          />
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
          error={unfreeze.error ?? undefined}
        />
      ) : (
        <StatusText variant="bodySm" message={unfreeze.error} />
      )}
      {recovering ? (
        <ConfirmSheet
          title={t('safety.noProofAction')}
          text={t('safety.noProofConfirm', { username: account?.username ?? '' })}
          onConfirm={async () => {
            router.replace('/recuperar');
            await signOutHere();
          }}
          onClose={() => setRecovering(false)}
        />
      ) : null}
    </Screen>
  );
}
