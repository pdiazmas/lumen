import {
  DISPUTE_DETAILS_MAX,
  DISPUTE_REASONS,
  DISPUTE_WINDOW_DAYS,
  type Dispute,
  type DisputeReason,
} from '@lumen/contracts';
import { announce, Button, ListItem, Sheet, Text, TextField, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { bancoApi } from './api';

/** Reclamar un cargo de tarjeta (BAN-33): el motivo y, si se quiere, qué pasó. */
export function DisputeSheet({
  movementId,
  merchant,
  onDone,
  onClose,
}: {
  movementId: string;
  merchant: string;
  onDone: (dispute: Dispute) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<DisputeReason | null>(null);
  const { data: status } = useResource(bancoApi.status);
  const [details, setDetails] = useState('');
  const send = useAction(
    async () => {
      if (!reason) return;
      const dispute = await bancoApi.dispute(movementId, { reason, details: details.trim() });
      announce(t('banco.said.disputed'));
      onDone(dispute);
    },
    { CONFLICT: 'banco.dispute.already', VALIDATION_FAILED: 'banco.dispute.tooLate' },
  );
  return (
    <Sheet visible title={t('banco.dispute.open')} onClose={onClose} busy={send.busy}>
      <Text tone="inkMuted">
        {[
          t('banco.dispute.text', { merchant }),
          t('banco.dispute.term', { days: DISPUTE_WINDOW_DAYS }),
        ].join(' ')}
      </Text>
      {status?.sandbox ? <Text tone="inkMuted">{t('banco.dispute.sandbox')}</Text> : null}
      <View accessibilityRole="radiogroup">
        {DISPUTE_REASONS.map((item, i) => (
          <ListItem
            key={item}
            title={t(`banco.dispute.reason.${item}`)}
            selected={reason === item}
            last={i === DISPUTE_REASONS.length - 1}
            onPress={() => setReason(item)}
          />
        ))}
      </View>
      <TextField
        label={t('banco.dispute.details')}
        help={t('common.optional')}
        value={details}
        onChangeText={setDetails}
        maxLength={DISPUTE_DETAILS_MAX}
        multiline
      />
      <StatusText message={send.error} />
      <Button
        label={t('banco.dispute.send')}
        variant="primary"
        block
        loading={send.busy}
        onPress={reason ? () => void send.run() : undefined}
      />
    </Sheet>
  );
}
