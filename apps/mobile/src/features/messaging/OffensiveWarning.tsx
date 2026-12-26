import { Button, SecurityAlert } from '@lumen/ui';
import { useTranslation } from 'react-i18next';

/** Antes de enviar algo que puede ofender: cambiarlo o enviarlo igualmente (CIT-21). */
export function OffensiveWarning({ onEdit, onSend }: { onEdit: () => void; onSend: () => void }) {
  const { t } = useTranslation();
  return (
    <SecurityAlert
      title={t('messages.offensiveTitle')}
      text={t('messages.offensiveText')}
      actions={
        <>
          <Button label={t('messages.offensiveEdit')} variant="solid" small onPress={onEdit} />
          <Button label={t('messages.offensiveSend')} variant="secondary" small onPress={onSend} />
        </>
      }
    />
  );
}
