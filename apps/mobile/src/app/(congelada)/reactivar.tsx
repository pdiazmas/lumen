import {
  EnableSecondFactorRequestSchema,
  type UnfreezeRequest,
  type VerificationState,
} from '@lumen/contracts';
import { Button, EmptyState, StatusText, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { accountApi, authApi } from '@/api/identity';
import { passkeysSupported, signWithPasskey } from '@/api/passkeys';
import { refreshAccount } from '@/api/refreshAccount';
import { safetyApi } from '@/api/safety';
import { signOutHere } from '@/api/signOutHere';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { CheckAgain } from '@/features/access/CheckAgain';
import { CaptureFlow } from '@/features/kyc/CaptureFlow';
import { verifyAtProvider } from '@/features/kyc/providerPage';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { useAccessFlow } from '@/state/accessFlow';
import { pendingSelfie } from '@/state/selfie';
import { useSession } from '@/state/session';

/** Reactivar la cuenta (NUC-25): primero un selfie nuevo y después la passkey o la contraseña. */
export default function Reactivar() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [tried, setTried] = useState<UnfreezeRequest['proof']['kind']>('passkey');

  const [review, setReview] = useState<'none' | 'waiting' | 'rejected'>('none');

  /** También vale si dice que es menor: reactivada, puede llevarse o borrar sus datos. */
  const settle = useCallback(async (sessionId: string, verification: VerificationState) => {
    if (verification === 'pending') {
      await pendingSelfie.save({ sessionId });
      return setReview('waiting');
    }
    await pendingSelfie.clear();
    setReview(verification === 'rejected' ? 'rejected' : 'none');
    if (verification !== 'rejected') setSelfie(sessionId);
  }, []);
  const check = useCallback(
    async (sessionId: string) =>
      settle(sessionId, (await accountApi.completeVerification(sessionId)).verification),
    [settle],
  );
  const takeSelfie = async () => {
    const { sessionId, url } = await accountApi.startVerification();
    return url ? settle(sessionId, await verifyAtProvider(url, sessionId)) : check(sessionId);
  };
  /** Si ya hay uno esperando a una persona, se mira cómo va antes de pedir otro. */
  const resume = useCallback(async () => {
    const saved = await pendingSelfie.load();
    if (saved) await check(saved.sessionId);
    return true;
  }, [check]);
  const { data: resumed, failed, reload } = useResource(resume);
  const passkeyProof = async (): Promise<UnfreezeRequest['proof']> => {
    const { challengeId, options } = await authApi.passkeyOptions();
    return { kind: 'passkey', challengeId, response: { ...(await signWithPasskey(options)) } };
  };
  const unfreeze = useAction(
    async (kind: 'passkey' | 'password') => {
      const proof = kind === 'passkey' ? await passkeyProof() : { kind, password };
      try {
        await safetyApi.unfreeze({ verificationSessionId: selfie ?? '', proof });
      } catch (error) {
        // Gastado por demasiadas contraseñas falladas: hace falta otro.
        if (error instanceof ApiError && error.code === 'FORBIDDEN') {
          setPassword('');
          setSelfie(null);
          setReview('rejected');
        }
        // Puede que ya esté reactivada: se perdió la respuesta o se hizo en otro dispositivo.
        const unsure =
          error instanceof ApiError && (error.code === 'NETWORK' || error.code === 'CONFLICT');
        if (!unsure || (await accountApi.me()).frozenAt) throw error;
      }
      await refreshAccount();
      router.replace('/inicio');
    },
    { INVALID_CREDENTIALS: 'auth.invalidPassword' },
  );

  const { errorOf, refOf, submit } = useCheckedForm(EnableSecondFactorRequestSchema, { password });
  const prove = (kind: UnfreezeRequest['proof']['kind']) => {
    setTried(kind);
    return unfreeze.run(kind);
  };
  // Que falle la passkey no dice nada de la contraseña.
  const wrongPassword = tried === 'password' ? unfreeze.error : null;

  if (!selfie && (!resumed || review !== 'none'))
    return (
      <Screen
        failed={failed && review !== 'waiting'}
        onRefresh={reload}
        header={<ScreenHeader title={t('safety.reactivateTitle')} leading={<BackButton />} />}
      >
        {review === 'waiting' ? (
          <EmptyState
            icon="calendario"
            title={t('safety.selfieReviewTitle')}
            text={t('safety.selfieReviewText')}
            action={<CheckAgain check={reload} failed={failed} />}
          />
        ) : null}
        {review === 'rejected' ? (
          <EmptyState
            icon="alerta"
            title={t('safety.selfieAgainTitle')}
            text={t('safety.selfieAgainText')}
            action={<Button label={t('safety.selfieAgain')} onPress={() => setReview('none')} />}
          />
        ) : null}
      </Screen>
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
              onPress={() => void prove('passkey')}
            />
          ) : null}
          {canPassword ? (
            <Button
              label={t('safety.reactivateTitle')}
              variant={canPasskey ? 'secondary' : 'primary'}
              block
              loading={unfreeze.busy}
              onPress={submit(() => void prove('password'))}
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
        {t(
          canPasskey && canPassword
            ? 'safety.proofText'
            : canPasskey
              ? 'safety.proofPasskey'
              : canPassword
                ? 'safety.proofPassword'
                : 'safety.noProof',
        )}
      </Text>
      {canPassword ? (
        <TextField
          ref={refOf('password')}
          label={t('auth.password')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          error={errorOf('password', t('auth.passwordHelp')) ?? wrongPassword ?? undefined}
        />
      ) : null}
      <StatusText variant="bodySm" message={tried === 'passkey' ? unfreeze.error : null} />
      {recovering ? (
        <ConfirmSheet
          title={t('safety.noProofAction')}
          text={t('safety.noProofConfirm', { username: account?.username ?? '' })}
          onConfirm={async () => {
            const username = account?.username ?? '';
            router.replace('/recuperar/identidad');
            await signOutHere();
            useAccessFlow.getState().setUsername(username);
          }}
          onClose={() => setRecovering(false)}
        />
      ) : null}
    </Screen>
  );
}
