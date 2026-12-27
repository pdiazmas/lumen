import { Button, EmptyState, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/shell/Screen';

/** La compra que se quedó sin respuesta sí se hizo: no se ha vuelto a cobrar (R9B-01). */
export function AlreadyPlaced({
  header,
  onSee,
  onCart,
}: {
  header: React.ReactNode;
  onSee: () => void;
  /** Volver al carrito, si queda algo que se añadió después. */
  onCart?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Screen header={header}>
      <EmptyState
        icon="confirmar"
        title={t('purchase.alreadyPlaced')}
        text={t(onCart ? 'purchase.alreadyPlacedKept' : 'purchase.alreadyPlacedText')}
        action={
          <View style={{ gap: space[2] }}>
            <Button label={t('purchase.seeOrder')} onPress={onSee} />
            {onCart ? (
              <Button label={t('purchase.seeCart')} variant="secondary" onPress={onCart} />
            ) : null}
          </View>
        }
      />
    </Screen>
  );
}
