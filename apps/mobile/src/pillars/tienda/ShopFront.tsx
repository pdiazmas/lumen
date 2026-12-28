import { IconButton, Text, space } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { SoldBy } from '@/shell/SoldBy';
import { tiendaApi } from './api';
import { ProductGrid } from './ProductGrid';
import { ReportSheet } from './ReportSheet';
import { ShopProblems } from './ShopProblems';
import { GridSkeleton } from './skeletons';
import { useProductFacts, useShippingText } from './texts';

/** El escaparate de una tienda: quién es, cuánto cuesta el envío y todo lo que vende. */
export default function ShopFront() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const shipping = useShippingText();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => tiendaApi.shop(id), [id]),
  );
  const praise = useProductFacts()({ rating: data?.rating ?? null, sold: data?.sold ?? 0 });
  const [reporting, setReporting] = useState(false);
  const query = useMemo(() => ({ shopId: id, sort: 'nuevo' as const }), [id]);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      missing={missing}
      header={
        <ScreenHeader
          title={data?.name ?? t('nav.tienda')}
          leading={<BackButton />}
          actions={
            data && !data.mine ? (
              <IconButton
                icon="escudo-alerta"
                label={t('tienda.reportKind.shops')}
                onPress={() => setReporting(true)}
              />
            ) : undefined
          }
        />
      }
    >
      {data ? (
        <>
          <View style={{ gap: space[2] }}>
            {data.paused ? <Text>{t('tienda.shopPaused')}</Text> : null}
            {data.description ? <Text>{data.description}</Text> : null}
            {praise.seen ? (
              <Text variant="label" accessibilityLabel={praise.spoken}>
                {praise.seen}
              </Text>
            ) : null}
            <Text variant="bodySm" tone="inkMuted">
              {`${shipping(data.shippingCents)} · ${t('tienda.dispatch', { count: data.dispatchDays })}`}
            </Text>
            <SoldBy id={id} load={tiendaApi.seller} />
            <ShopProblems percent={data.problemPercent} />
          </View>
          {data.paused ? null : (
            <ListSection title={t('tienda.products')}>
              <ProductGrid query={query} />
            </ListSection>
          )}
        </>
      ) : failed ? null : (
        <GridSkeleton />
      )}
      {reporting ? <ReportSheet kind="shops" id={id} onClose={() => setReporting(false)} /> : null}
    </Screen>
  );
}
