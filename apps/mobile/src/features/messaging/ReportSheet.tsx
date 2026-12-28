import { MAX_REPORT_MESSAGES, type ReportReason } from '@lumen/contracts';
import { Button, Sheet, StatusText, Switch, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { blockAccount } from '@/messaging/blockAccount';
import { useAction } from '@/api/useAction';
import { reportApi } from '@/messaging/api';
import type { MessagingRuntime } from '@/messaging/runtime';
import type { StoredMessage } from '@/messaging/store';
import { ReportReasons } from '@/shell/ReportReasons';
import { usePeerName } from './usePeerName';

interface ReportSheetProps {
  runtime: MessagingRuntime;
  /** El mensaje denunciado: su autor es la persona denunciada. */
  message: Pick<StoredMessage, 'peerId' | 'mode' | 'senderId'> & { id?: string };
  onClose: () => void;
  /** `blocked`: además se ha bloqueado a esa persona. */
  onDone: (blocked: boolean) => void;
}

/**
 * Denunciar y bloquear desde el chat (MSG-40). El servidor no puede leer el chat: con la denuncia
 * van solo unos pocos mensajes suyos, y se avisa antes de enviarlos.
 */
export function ReportSheet({ runtime, message, onClose, onDone }: ReportSheetProps) {
  const { t } = useTranslation();
  const name = usePeerName(message.senderId);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [block, setBlock] = useState(true);
  /** En Citas el chat desaparece al denunciar: antes de salir se dice qué pasa ahora. */
  const [sentAbout, setSentAbout] = useState<string | null>(null);
  const send = useAction(async (chosen: ReportReason) => {
    const { mode, senderId } = message;
    const messages = await runtime.reportEvidence(message, MAX_REPORT_MESSAGES);
    const { report = reportApi.send, onPart } = runtime.rules(mode);
    const filed = report({ accountId: senderId, reason: chosen, messages });
    // Que deje de escribir no depende de la denuncia: si falla, se bloquea igual y se repite (PRI2-03).
    // Va después porque a quien ya no se ve en Citas no siempre se le puede denunciar.
    const [sent] = await Promise.allSettled([filed]);
    if (block) await blockAccount(senderId);
    if (sent.status === 'rejected') throw sent.reason;
    await runtime.partWays(senderId, mode);
    if (onPart) setSentAbout(name);
    else onDone(block);
  });
  if (sentAbout !== null) {
    const leave = () => onDone(block);
    return (
      <Sheet visible title={t('citas.reportSentTitle')} onClose={leave}>
        <Text>
          {t(block ? 'citas.reportSentBlocked' : 'citas.reportSentText', { name: sentAbout })}
        </Text>
        <Button label={t('citas.reportSentDone')} block onPress={leave} />
      </Sheet>
    );
  }
  return (
    <Sheet visible title={t('messages.reportTitle', { name })} onClose={onClose}>
      <ReportReasons value={reason} onChange={setReason} />
      <Switch label={t('messages.reportAndBlock')} value={block} onChange={setBlock} last />
      <Text variant="bodySm" tone="inkMuted">
        {t(message.id ? 'messages.reportEvidenceNear' : 'messages.reportEvidence', {
          count: MAX_REPORT_MESSAGES,
        })}
      </Text>
      <StatusText message={send.error} />
      <Button
        label={t('messages.reportSend')}
        block
        onPress={reason && !send.busy ? () => void send.run(reason) : undefined}
      />
    </Sheet>
  );
}
