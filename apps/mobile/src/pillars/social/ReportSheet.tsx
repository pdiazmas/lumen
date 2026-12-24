import type { ReportReason, SocialReport } from '@lumen/contracts';
import { Button, Sheet, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { ErrorText } from '@/shell/ErrorText';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { ReportReasons } from '@/shell/ReportReasons';
import { controlsApi } from './api';

/** Denunciar una publicación, un comentario, una historia o una cuenta (SOC-24). */
export function ReportSheet({
  target,
  onClose,
}: {
  target: Pick<SocialReport, 'kind' | 'targetId'>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [done, setDone] = useState(false);
  const send = useAction(async (chosen: ReportReason) => {
    await controlsApi.report({ ...target, reason: chosen });
    setDone(true);
  });
  return (
    <Sheet visible title={t(`social.report.${target.kind}`)} onClose={onClose}>
      {done ? (
        <View style={{ gap: space[3] }}>
          <Text accessibilityLiveRegion="polite">{t('messages.reportDone')}</Text>
          <Button label={t('social.close')} variant="secondary" block onPress={onClose} />
        </View>
      ) : (
        <>
          <ReportReasons value={reason} onChange={setReason} />
          <Text variant="bodySm" tone="inkMuted">
            {t('social.reportText')}
          </Text>
          {send.error ? <ErrorText>{send.error}</ErrorText> : null}
          <Button
            label={t('messages.reportSend')}
            block
            loading={send.busy}
            onPress={reason ? () => void send.run(reason) : undefined}
          />
        </>
      )}
    </Sheet>
  );
}
