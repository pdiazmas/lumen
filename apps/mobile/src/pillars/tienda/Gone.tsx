import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Se llega desde un pedido, un guardado o «Comprar», y quien vende ya lo ha quitado: se dice eso. */
export function Gone({ title }: { title: string }) {
  return (
    <Screen header={<ScreenHeader title={title} leading={<BackButton />} />}>
      <GoneText />
    </Screen>
  );
}

/** Lo mismo dentro de una pantalla que ya tiene su cabecera. */
export function GoneText() {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="tienda"
      title={t('tienda.gone')}
      text={t('tienda.goneText')}
      action={
        <Button
          label={t('tienda.seeProducts')}
          variant="secondary"
          onPress={() => router.dismissTo('/tienda')}
        />
      }
    />
  );
}
