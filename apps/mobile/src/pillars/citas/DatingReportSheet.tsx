import {
  DATING_REPORT_DETAILS_MAX,
  DatingReportReasonSchema,
  MAX_REPORT_MESSAGES,
  type DatingProfile,
  type DatingReportReason,
} from '@lumen/contracts';
import { Button, Sheet, Switch, Text, TextField, StatusText } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { blockAccount } from '@/messaging/blockAccount';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import { ReportReasons } from '@/shell/ReportReasons';
import { citasApi } from './api';
import { forgetMatch } from './chatRules';
import { nameOf } from './ProfileView';

/**
 * Denunciar un perfil de Citas (CIT-24). La revisa una persona del equipo y, desde ya, las dos
 * personas dejan de verse en Citas. Los últimos mensajes del chat solo se adjuntan si se elige. A
 * quien ha sido un match, que sabe quién eres en LUMEN, se le bloquea además en el resto de la app.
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
  const [block, setBlock] = useState(true);
  /** Cómo ha acabado: solo en Citas, en todo LUMEN, o denunciado pero sin poder bloquear. */
  const [sent, setSent] = useState<'Text' | 'Blocked' | 'NotBlocked' | null>(null);
  const peerId = target.accountId;
  const name = nameOf(target);
  // Sin chat con esta persona (lo normal en Descubrir) no hay mensajes que adjuntar.
  // Se mira su conversación y no la lista, donde un chat oculto no sale.
  const lastSaid = useCallback((r: MessagingRuntime) => r.thread('dating', peerId, 1), [peerId]);
  const hasChat = !!useMessagingData(lastSaid)?.length;
  // Sin match no tiene `username`: ni sabe qué cuenta eres ni se le puede bloquear.
  const blockable = !!target.username;
  const blocking = useAction(async () =>
    setSent(
      await blockAccount(peerId).then(
        () => 'Blocked' as const,
        () => 'NotBlocked' as const,
      ),
    ),
  );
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
    // La denuncia ya está hecha: si el bloqueo falla, se dice, pero no se vuelve a denunciar.
    if (blockable && block) await blocking.run();
    else setSent('Text');
  });
  if (sent) {
    return (
      <Sheet visible title={t('citas.reportSentTitle')} onClose={onDone}>
        <Text>{t(`citas.reportSent${sent}`, { name, username: target.username })}</Text>
        {sent === 'NotBlocked' ? (
          <>
            {/* La denuncia ha borrado el match y el chat: desde aquí es donde se puede repetir. */}
            <Button
              label={t('citas.reportBlockAgain')}
              block
              loading={blocking.busy}
              onPress={() => void blocking.run()}
            />
            <Button
              label={t('auth.notNow')}
              variant="secondary"
              block
              disabled={blocking.busy}
              onPress={onDone}
            />
          </>
        ) : (
          <Button label={t('citas.reportSentDone')} block onPress={onDone} />
        )}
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
      {blockable ? (
        <Switch
          label={t('citas.reportBlock')}
          description={t('citas.reportBlockText', { name })}
          value={block}
          onChange={setBlock}
          last
        />
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {t(reason ? 'citas.reportReview' : 'citas.reportMissing')}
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
