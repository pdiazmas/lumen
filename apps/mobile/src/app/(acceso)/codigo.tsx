import { Button, OtpField, SecurityAlert, StatusText, Text } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { completeSignIn } from '@/api/completeSignIn';
import { ApiError } from '@/api/client';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { ResendCode } from '@/features/access/ResendCode';
import { AuthScreen } from '@/shell/AuthScreen';
import { useAccessFlow } from '@/state/accessFlow';

const CODE_LENGTH = 6;

/** Introduce el código (m-nuc-codigo). Al completar las seis cifras se comprueba solo. */
export default function Codigo() {
  const { t } = useTranslation();
  const { request, challengeId, resendAfterSeconds, setChallenge } = useAccessFlow();
  const [code, setCode] = useState('');
  /** Solo se enseña el resultado de lo último que se ha hecho. */
  const [last, setLast] = useState<'verify' | 'resend'>('verify');

  const verify = useAction(async (typed: string) => {
    setLast('verify');
    try {
      await completeSignIn(await authApi.verifyCode(challengeId ?? '', typed));
    } catch (error) {
      // Si el servidor no ha llegado a mirarlo (sin red, caído), el código sigue valiendo.
      const unread =
        error instanceof ApiError &&
        (error.code === 'NETWORK' || error.code === 'RATE_LIMITED' || error.status >= 500);
      if (!unread) setCode('');
      throw error;
    }
  });
  const resend = useAction(async () => {
    setLast('resend');
    if (!request) return;
    const res = await authApi.startCode(request);
    // Ha vuelto a cambiar el contacto: el código que espera ya es de otro (ESP9-06).
    if (useAccessFlow.getState().request !== request) return;
    setChallenge(request, res.challengeId, res.resendAfterSeconds);
    setCode('');
  });
  const type = (typed: string) => {
    setCode(typed);
    if (typed.length === CODE_LENGTH && typed !== code) void verify.run(typed);
  };

  if (!request || !challengeId) return <Redirect href="/" />;
  const { channel, destination } = request.contact;
  const { error, busy } = last === 'resend' ? resend : verify;
  const notice = last === 'resend' && !busy ? t('auth.codeResent') : null;
  return (
    <AuthScreen
      title={t('auth.codeTitle')}
      footer={
        <Button
          label={t('auth.verify')}
          block
          disabled={code.length !== CODE_LENGTH}
          loading={verify.busy}
          onPress={() => void verify.run(code)}
        />
      }
    >
      <Text tone="inkMuted">
        {t(channel === 'email' ? 'auth.codeSentEmail' : 'auth.codeSent', { destination })}
      </Text>
      <OtpField
        label={t('auth.codeLabel')}
        length={CODE_LENGTH}
        value={code}
        onChange={type}
        autoFocus
        error={error}
      />
      <StatusText variant="bodySm" tone="inkMuted" message={error ? null : notice} />
      {last === 'verify' && verify.errorCode === 'ACCOUNT_NOT_FOUND' ? (
        <Button
          label={t('welcome.createAccount')}
          variant="secondary"
          onPress={() => router.replace('/registro')}
        />
      ) : null}
      <ResendCode
        sent={{ challengeId: challengeId ?? '', resendAfterSeconds }}
        busy={resend.busy}
        onPress={() => void resend.run()}
      />
      <Button
        label={t(channel === 'email' ? 'auth.changeEmail' : 'auth.changePhone')}
        variant="ghost"
        small
        onPress={() => router.back()}
      />
      <Button
        label={t('auth.cantSignIn')}
        variant="ghost"
        small
        onPress={() => router.push('/recuperar')}
      />
      <SecurityAlert
        tone="info"
        icon="candado"
        title={t('auth.neverShareTitle')}
        text={t('auth.neverShareText')}
      />
    </AuthScreen>
  );
}
