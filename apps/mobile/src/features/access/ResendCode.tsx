import type { OtpStartResponse } from '@lumen/contracts';
import { Button, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { mmss, useCountdown } from './useCountdown';

/** Pedir otro código: primero la cuenta atrás y después el botón. */
export function ResendCode({
  sent,
  busy,
  onPress,
}: {
  sent: Pick<OtpStartResponse, 'challengeId' | 'resendAfterSeconds'>;
  busy: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const left = useCountdown(sent.resendAfterSeconds, sent.challengeId);
  if (left > 0)
    return (
      <Text variant="bodySm" tone="inkMuted">
        {t('auth.resendIn', { time: mmss(left) })}
      </Text>
    );
  return <Button label={t('auth.resend')} variant="ghost" small loading={busy} onPress={onPress} />;
}
