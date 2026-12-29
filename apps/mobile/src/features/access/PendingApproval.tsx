import type { Approval } from '@lumen/contracts';
import { Button, Card, OtpField, StatusText, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { approvalsApi } from '@/api/approvals';
import { useAction } from '@/api/useAction';

const NUMBER_LENGTH = 2;

/** Algo que un navegador ha pedido con esta cuenta. Se aprueba con el número que enseña él. */
export function PendingApproval({
  approval: { id, kind, deviceName },
  onDecided,
}: {
  approval: Approval;
  onDecided: (approved: boolean) => void;
}) {
  const { t } = useTranslation();
  const [number, setNumber] = useState('');
  const messages = {
    INVALID_CREDENTIALS: 'approve.wrongNumber',
    CHALLENGE_EXPIRED: 'approve.gone',
  };
  const approve = useAction(async () => {
    await approvalsApi.approve(id, Number(number));
    onDecided(true);
  }, messages);
  const deny = useAction(async () => {
    await approvalsApi.deny(id);
    onDecided(false);
  }, messages);
  return (
    <Card>
      <View style={{ gap: space[3] }}>
        <Text variant="titleSm">{t(`approve.kind.${kind}`, { device: deviceName })}</Text>
        <Text tone="inkMuted">{t('approve.askedText')}</Text>
        <OtpField
          label={t('approve.number')}
          length={NUMBER_LENGTH}
          value={number}
          onChange={setNumber}
        />
        <StatusText message={approve.error ?? deny.error} />
        <Button
          label={t('approve.approve')}
          block
          disabled={number.length < NUMBER_LENGTH}
          loading={approve.busy}
          onPress={() => void approve.run()}
        />
        <Button
          label={t('approve.notMe')}
          variant="danger"
          block
          loading={deny.busy}
          onPress={() => void deny.run()}
        />
      </View>
    </Card>
  );
}
