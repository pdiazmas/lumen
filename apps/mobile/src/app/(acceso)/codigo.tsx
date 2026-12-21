import { Button, OtpField, SecurityAlert, Text } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { completeSignIn } from '@/api/completeSignIn';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { AuthScreen } from '@/shell/AuthScreen';
import { useAccessFlow } from '@/state/accessFlow';

function useCountdown(seconds: number) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    const timer = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [seconds]);
  return left;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Introduce el código (m-nuc-codigo). */
export default function Codigo() {
  const { t } = useTranslation();
  const { contact, challengeId, resendAfterSeconds, setChallenge, reset } = useAccessFlow();
  const [code, setCode] = useState('');
  const left = useCountdown(resendAfterSeconds);

  const verify = useAction(async () =>
    completeSignIn(await authApi.verifyCode(challengeId!, code)),
  );
  const resend = useAction(async () => {
    const res = await authApi.startCode({ contact: contact! });
    setChallenge(contact!, res.challengeId, res.resendAfterSeconds);
    setCode('');
  });

  if (!contact || !challengeId) return <Redirect href="/" />;
  return (
    <AuthScreen
      title={t('auth.codeTitle')}
      footer={
        <Button
          label={t('auth.verify')}
          block
          disabled={code.length !== 6}
          loading={verify.busy}
          onPress={() => void verify.run()}
        />
      }
    >
      <Text tone="inkMuted">{t('auth.codeSent', { destination: contact.destination })}</Text>
      <OtpField label={t('auth.codeLabel')} value={code} onChange={setCode} />
      {verify.error || resend.error ? (
        <Text variant="bodySm" tone="danger" accessibilityLiveRegion="polite">
          {verify.error ?? resend.error}
        </Text>
      ) : null}
      {verify.errorCode === 'ACCOUNT_NOT_FOUND' ? (
        <Button
          label={t('welcome.createAccount')}
          variant="secondary"
          onPress={() => {
            reset();
            router.replace('/registro');
          }}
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
      <SecurityAlert
        tone="info"
        icon="candado"
        title={t('auth.neverShareTitle')}
        text={t('auth.neverShareText')}
      />
    </AuthScreen>
  );
}
