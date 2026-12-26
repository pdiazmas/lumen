import { Button, EmptyState } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/shell/Screen';

/** La compra que se quedó sin respuesta sí se hizo: no se ha vuelto a cobrar (R9B-01). */
export function AlreadyPlaced({ header, onSee }: { header: React.ReactNode; onSee: () => void }) {
  const { t } = useTranslation();
  return (
    <Screen header={header}>
      <EmptyState
        icon="confirmar"
        title={t('purchase.alreadyPlaced')}
        text={t('purchase.alreadyPlacedText')}
        action={<Button label={t('purchase.seeOrder')} onPress={onSee} />}
      />
    </Screen>
  );
}
