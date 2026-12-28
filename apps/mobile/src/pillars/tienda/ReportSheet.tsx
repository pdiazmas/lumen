import { PRODUCT_REPORT_REASONS, type ProductReport } from '@lumen/contracts';
import { Button, Sheet, StatusText, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { ReportReasons } from '@/shell/ReportReasons';
import { tiendaApi, type ReportedInShop } from './api';

/** De lo que se vende; el acoso es cosa de lo que se escribe. */
const SHOP_REASONS = PRODUCT_REPORT_REASONS.filter((reason) => reason !== 'acoso');

/** Los mismos motivos, dichos de lo que se denuncia. */
const REASON_TEXTS = {
  products: 'tienda.reason',
  shops: 'tienda.shopReason',
  reviews: 'moderation.reason',
} as const satisfies Record<ReportedInShop, string>;

/**
 * Denunciar un producto, una opinión o una tienda: falso, ilegal o engañoso (TRV-22). Lo revisa una
 * persona del equipo.
 */
export function ReportSheet({
  kind,
  id,
  onClose,
}: {
  kind: ReportedInShop;
  id: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<ProductReport['reason'] | null>(null);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const send = useAction(async () => {
    await tiendaApi.report(kind, id, { reason: reason!, text });
    setSent(true);
  });
  return (
    <Sheet
      visible
      title={t(`tienda.reportKind.${kind}`)}
      onClose={onClose}
      footer={
        sent ? (
          <Button label={t('moderation.done')} block onPress={onClose} />
        ) : (
          <>
            <StatusText message={send.error} />
            <Button
              label={t('moderation.reportTitle')}
              block
              loading={send.busy}
              onPress={reason ? () => void send.run() : undefined}
            />
          </>
        )
      }
    >
      {sent ? (
        <StatusText tone="ink" message={t('moderation.sent')} />
      ) : (
        <>
          <Text tone="inkMuted">{t('moderation.reportIntro')}</Text>
          <ReportReasons
            title={t('moderation.what')}
            reasons={kind === 'reviews' ? PRODUCT_REPORT_REASONS : SHOP_REASONS}
            label={(item) => t(`${REASON_TEXTS[kind]}.${item}`)}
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
        </>
      )}
    </Sheet>
  );
}
