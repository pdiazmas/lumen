import { PRODUCT_REPORT_REASONS, type ProductReport } from '@lumen/contracts';
import { Button, Sheet, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { ReportReasons } from '@/shell/ReportReasons';
import { tiendaApi } from './api';

/** Denunciar un producto: falso, ilegal o engañoso (TRV-22). Lo revisa una persona del equipo. */
export function ReportProductSheet({
  productId,
  onClose,
}: {
  productId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<ProductReport['reason'] | null>(null);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const send = useAction(async () => {
    await tiendaApi.report(productId, { reason: reason!, text });
    setSent(true);
  });
  return (
    <Sheet visible title={t('tienda.report')} onClose={onClose}>
      {sent ? (
        <>
          <Text>{t('moderation.sent')}</Text>
          <Button label={t('moderation.done')} block onPress={onClose} />
        </>
      ) : (
        <>
          <Text tone="inkMuted">{t('moderation.reportIntro')}</Text>
          <ReportReasons
            title={t('moderation.what')}
            reasons={PRODUCT_REPORT_REASONS}
            label={(item) => t(`moderation.reason.${item}`)}
            value={reason}
            onChange={setReason}
          />
          <TextField
            label={t('tienda.reportDetails')}
            help={t('common.optional')}
            value={text}
            onChangeText={setText}
            maxLength={300}
            multiline
          />
          {send.error ? <Text tone="danger">{send.error}</Text> : null}
          <Button
            label={t('moderation.reportTitle')}
            block
            loading={send.busy}
            onPress={reason ? () => void send.run() : undefined}
          />
        </>
      )}
    </Sheet>
  );
}
