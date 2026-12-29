import type { Approval } from '@lumen/contracts';
import { Button, Card, OtpField, StatusText, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { approvalsApi } from '@/api/approvals';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';

const NUMBER_LENGTH = 2;

export type Decision = 'approved' | 'rejected' | 'wrongNumber';

/** Algo que un navegador ha pedido con esta cuenta. Se aprueba con el número que enseña él. */
export function PendingApproval({
  approval: { id, kind, deviceName },
  onDecided,
}: {
  approval: Approval;
  onDecided: (as: Decision) => void;
}) {
  const { t } = useTranslation();
  const [number, setNumber] = useState('');
  const messages = { CHALLENGE_EXPIRED: 'approve.gone' };
  const approve = useAction(async () => {
    try {
      await approvalsApi.approve(id, Number(number));
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'INVALID_CREDENTIALS') throw error;
      // La petición ya no existe y esta tarjeta se va: lo dice la pantalla.
      return onDecided('wrongNumber');
    }
    onDecided('approved');
  }, messages);
  const deny = useAction(async () => {
    await approvalsApi.deny(id);
    onDecided('rejected');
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
