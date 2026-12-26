import { Text } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { tiendaApi } from './api';
import { ProductGrid } from './ProductGrid';
import { useShippingText } from './texts';

/** El escaparate de una tienda: quién es, cuánto cuesta el envío y todo lo que vende. */
export default function ShopFront() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const shipping = useShippingText();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => tiendaApi.shop(id), [id]),
  );
  const query = useMemo(() => ({ shopId: id, sort: 'nuevo' as const }), [id]);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing}
      header={<ScreenHeader title={data?.name ?? t('nav.tienda')} leading={<BackButton />} />}
    >
      {data ? (
        <>
          {data.description ? <Text>{data.description}</Text> : null}
          <Text variant="bodySm" tone="inkMuted">
            {`${shipping(data.shippingCents)} · ${t('tienda.dispatch', { count: data.dispatchDays })}`}
          </Text>
          <ListSection title={t('tienda.products')}>
            <ProductGrid query={query} />
          </ListSection>
        </>
      ) : null}
    </Screen>
  );
}
