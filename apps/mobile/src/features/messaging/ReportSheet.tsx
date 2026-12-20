import { MAX_REPORT_MESSAGES, ReportReasonSchema, type ReportReason } from '@lumen/contracts';
import { Button, ListItem, Sheet, Switch, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { reportApi } from '@/messaging/api';
import type { MessagingRuntime } from '@/messaging/runtime';
import type { StoredMessage } from '@/messaging/store';
import { usePeerName } from './usePeerName';

interface ReportSheetProps {
  runtime: MessagingRuntime;
  /** El mensaje denunciado: su autor es la persona denunciada. */
  message: Pick<StoredMessage, 'peerId' | 'mode' | 'senderId'>;
  onClose: () => void;
  onDone: () => void;
}

/**
 * Denunciar y bloquear desde el chat (MSG-40). El servidor no puede leer el chat: con la denuncia
 * van solo los últimos mensajes de texto de esa persona, y se avisa antes de enviarlos.
 */
export function ReportSheet({ runtime, message, onClose, onDone }: ReportSheetProps) {
  const { t } = useTranslation();
  const name = usePeerName(message.senderId);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [block, setBlock] = useState(true);
  const send = useAction(async (chosen: ReportReason) => {
    const { peerId, mode, senderId } = message;
    const messages = await runtime.reportEvidence(peerId, mode, senderId, MAX_REPORT_MESSAGES);
    await reportApi.send({ accountId: senderId, reason: chosen, messages });
    if (block) await safetyApi.block(senderId);
    onDone();
  });
  return (
    <Sheet visible title={t('messages.reportTitle', { name })} onClose={onClose}>
      <Text variant="label">{t('messages.reportReason')}</Text>
      <View>
        {ReportReasonSchema.options.map((r, i, all) => (
          <ListItem
            key={r}
            title={t(`messages.reasons.${r}`)}
            selected={reason === r}
            last={i === all.length - 1}
            onPress={() => setReason(r)}
          />
        ))}
      </View>
      <Switch label={t('messages.reportAndBlock')} value={block} onChange={setBlock} last />
      <Text variant="bodySm" tone="inkMuted">
        {t('messages.reportEvidence', { count: MAX_REPORT_MESSAGES })}
      </Text>
      {send.error ? <Text tone="danger">{send.error}</Text> : null}
      <Button
        label={t('messages.reportSend')}
        block
        onPress={reason && !send.busy ? () => void send.run(reason) : undefined}
      />
    </Sheet>
  );
}
