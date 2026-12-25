import type { ReportReason } from '@lumen/contracts';
import { Button, Sheet, StatusText, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { ReportReasons } from './ReportReasons';

/** Denunciar algo a la vista de todos: el motivo y qué pasa después (SOC-24). */
export function ReportSheet({
  title,
  onSend,
  onClose,
}: {
  title: string;
  onSend: (reason: ReportReason) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [done, setDone] = useState(false);
  const send = useAction(async (chosen: ReportReason) => {
    await onSend(chosen);
    setDone(true);
  });
  return (
    <Sheet visible title={title} onClose={onClose}>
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
          <StatusText message={send.error} />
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
