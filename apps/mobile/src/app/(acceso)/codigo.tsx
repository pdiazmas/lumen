import { Button, OtpField, SecurityAlert, Text } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { completeSignIn } from '@/api/completeSignIn';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { AuthScreen } from '@/shell/AuthScreen';
import { useAccessFlow } from '@/state/accessFlow';

const CODE_LENGTH = 6;

/** Segundos que faltan. Vuelve a empezar con cada código pedido, aunque la espera sea la misma. */
function useCountdown(seconds: number, challengeId: string | null) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    const timer = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [seconds, challengeId]);
  return left;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Introduce el código (m-nuc-codigo). Al completar las seis cifras se comprueba solo. */
export default function Codigo() {
  const { t } = useTranslation();
  const { request, challengeId, resendAfterSeconds, setChallenge } = useAccessFlow();
  const [code, setCode] = useState('');
  /** Solo se enseña el resultado de lo último que se ha hecho. */
  const [last, setLast] = useState<'verify' | 'resend'>('verify');
  const left = useCountdown(resendAfterSeconds, challengeId);

  const verify = useAction(async (typed: string) => {
    setLast('verify');
    try {
      await completeSignIn(await authApi.verifyCode(challengeId!, typed));
    } catch (error) {
      setCode('');
      throw error;
    }
  });
  const resend = useAction(async () => {
    setLast('resend');
    const res = await authApi.startCode(request!);
    setChallenge(request!, res.challengeId, res.resendAfterSeconds);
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
      />
      {error || notice ? (
        <Text
          variant="bodySm"
          tone={error ? 'danger' : 'inkMuted'}
          accessibilityLiveRegion="polite"
        >
          {error ?? notice}
        </Text>
      ) : null}
      {last === 'verify' && verify.errorCode === 'ACCOUNT_NOT_FOUND' ? (
        <Button
          label={t('welcome.createAccount')}
          variant="secondary"
          onPress={() => router.replace('/registro')}
        />
      ) : null}
      {left > 0 ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('auth.resendIn', { time: mmss(left) })}
        </Text>
      ) : (
        <Button
          label={t('auth.resend')}
          variant="ghost"
          small
          loading={resend.busy}
          onPress={() => void resend.run()}
        />
      )}
      <Button
        label={t(channel === 'email' ? 'auth.changeEmail' : 'auth.changePhone')}
        variant="ghost"
        small
        onPress={() => router.back()}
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
