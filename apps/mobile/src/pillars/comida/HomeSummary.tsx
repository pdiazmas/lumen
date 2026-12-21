import { Button, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { SummaryCard } from '@/center/SummaryCard';
import { comidaApi } from './api';
import { repeatOrder } from './cartStore';
import { isActive, useOrderStatus } from './texts';

/**
 * Comida en Inicio (TRV-02): el pedido en marcha con su hora; si no hay, repetir el último o ir a
 * pedir. Si Comida no responde, Inicio sigue sin esta tarjeta.
 */
export default function ComidaHomeSummary() {
  const { t } = useTranslation();
  const status = useOrderStatus();
  const { data } = useFocusedResource(comidaApi.orders);
  if (!data) return null;
  const active = data.orders.find(isActive);
  const [last] = data.orders;
  const title = active
    ? t('comida.yourOrder', { name: active.restaurantName })
    : t('comida.homeTitle');
  const text = active
    ? status(active)
    : last
      ? t('comida.homeLast', { name: last.restaurantName })
      : t('comida.homeText');
  return (
    <SummaryCard
      icon="comida"
      label={t('nav.comida')}
      href={active ? { pathname: '/comida/pedido/[id]', params: { id: active.id } } : '/comida'}
      accessibilityLabel={`${title}. ${text}`}
    >
      <View style={{ gap: space[1] }}>
        <Text variant="titleMd">{title}</Text>
        <Text tone="inkMuted">{text}</Text>
      </View>
      {!active && last ? (
        <View style={{ flexDirection: 'row' }}>
          <Button
            label={t('comida.homeRepeat')}
            variant="solid"
            small
            onPress={() => {
              repeatOrder(last);
              router.push('/comida/carrito');
            }}
          />
        </View>
      ) : null}
    </SummaryCard>
  );
}
