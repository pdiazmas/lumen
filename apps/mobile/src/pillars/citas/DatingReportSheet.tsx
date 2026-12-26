import {
  DATING_REPORT_DETAILS_MAX,
  DatingReportReasonSchema,
  MAX_REPORT_MESSAGES,
  type DatingProfile,
  type DatingReportReason,
} from '@lumen/contracts';
import { Button, Sheet, Switch, Text, TextField, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import { ReportReasons } from '@/shell/ReportReasons';
import { citasApi } from './api';
import { forgetMatch } from './chatRules';
import { nameOf } from './ProfileView';

const datingChats = (runtime: MessagingRuntime) => runtime.conversations('dating');

/**
 * Denunciar un perfil de Citas (CIT-24). La revisa una persona del equipo y, desde ya, las dos
 * personas dejan de verse en Citas. Los últimos mensajes del chat solo se adjuntan si se elige.
 */
export function DatingReportSheet({
  target,
  onClose,
  onDone,
}: {
  target: Pick<DatingProfile, 'accountId' | 'displayName' | 'username'>;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const [reason, setReason] = useState<DatingReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [attach, setAttach] = useState(true);
  const [sent, setSent] = useState(false);
  const peerId = target.accountId;
  const name = nameOf(target);
  // Sin chat con esta persona (lo normal en Descubrir) no hay mensajes que adjuntar.
  const hasChat = useMessagingData(datingChats)?.some((c) => c.peerId === peerId) ?? false;
  const send = useAction(async (chosen: DatingReportReason) => {
    const messages =
      attach && runtime && hasChat
        ? await runtime.reportEvidence(
            { peerId, mode: 'dating', senderId: peerId },
            MAX_REPORT_MESSAGES,
          )
        : [];
    await citasApi.report({
      targetId: peerId,
      reason: chosen,
      details: details.trim() || null,
      messages,
    });
    forgetMatch(peerId);
    await runtime?.forget('dating', peerId);
    setSent(true);
  });
  if (sent) {
    return (
      <Sheet visible title={t('citas.reportSentTitle')} onClose={onDone}>
        <Text>{t('citas.reportSentText', { name })}</Text>
        <Button label={t('citas.reportSentDone')} block onPress={onDone} />
      </Sheet>
    );
  }
  return (
    <Sheet visible title={t('citas.reportTitle', { name })} onClose={onClose}>
      <ReportReasons
        value={reason}
        onChange={setReason}
        reasons={DatingReportReasonSchema.options}
        label={(r) => t(`citas.reportReasons.${r}`)}
      />
      <TextField
        label={t('citas.reportDetails')}
        value={details}
        onChangeText={setDetails}
        maxLength={DATING_REPORT_DETAILS_MAX}
        multiline
      />
      {hasChat ? (
        <Switch
          label={t('citas.reportAttach', { count: MAX_REPORT_MESSAGES })}
          value={attach}
          onChange={setAttach}
          last
        />
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {t('citas.reportReview')}
      </Text>
      <StatusText message={send.error} />
      <Button
        label={t('citas.reportSend')}
        block
        loading={send.busy}
        onPress={reason ? () => void send.run(reason) : undefined}
      />
    </Sheet>
  );
}
