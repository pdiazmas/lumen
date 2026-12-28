import type { ReelAd } from '@lumen/contracts';
import {
  Badge,
  Button,
  ListItem,
  Sheet,
  Text,
  radius,
  space,
  useTheme,
  SheetGroup,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { privacyApi } from '@/api/privacy';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { ProductPhoto, ProductSheet, useShippingText } from '@/shell/ProductSheet';
import { adsApi } from './api';

/** La foto de lo que se vende, en vertical como en la Tienda. */
const PHOTO = { width: 72, height: 90, borderRadius: radius.md } as const;

/** En una pantalla ancha no se estira de lado a lado. */
const CARD_MAX = 400;

/** Por qué sale este anuncio, y cómo quitarlo o cambiar lo que se usa para elegirlo (NUC-24). */
function AdInfoSheet({
  ad,
  onClose,
  onHide,
}: {
  ad: ReelAd;
  onClose: () => void;
  onHide: () => void;
}) {
  const { t } = useTranslation();
  // Pudo aceptarla después de cargar el feed: los que ya están elegidos no cambian.
  const { data: consents } = useResource(privacyApi.consents);
  const accepted = consents?.some(({ purpose, granted }) => purpose === 'ads' && granted);
  return (
    <Sheet visible title={t('social.ads.why')} onClose={onClose}>
      <Text tone="inkMuted">{t('social.ads.paidBy', { name: ad.product.venueName })}</Text>
      <Text tone="inkMuted">
        {t(
          ad.personalized
            ? 'social.ads.whyTaste'
            : ad.consented
              ? 'social.ads.whyUnmatched'
              : accepted
                ? 'social.ads.whyLater'
                : 'social.ads.whyGeneral',
        )}
      </Text>
      <View>
        <ListItem icon="ocultar" title={t('social.ads.hide')} onPress={onHide} />
        <ListItem
          icon="ajustes"
          title={t('social.ads.settings')}
          chevron
          last
          onPress={() => {
            onClose();
            router.push('/privacidad/consentimientos');
          }}
        />
      </View>
    </Sheet>
  );
}

/**
 * Lo que un reel lleva de más cuando es un anuncio (EMP-06): la marca de publicidad y el producto,
 * con su precio y el botón de comprar sin salir del vídeo.
 */
export function AdCard({
  ad,
  active,
  onSheet,
  onHide,
}: {
  ad: ReelAd;
  /** Está en pantalla: es cuando cuenta como visto. */
  active: boolean;
  /** Se ha abierto o cerrado una de sus hojas. */
  onSheet: (open: boolean) => void;
  onHide: (adId: string) => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const shipping = useShippingText();
  const { colors } = useTheme();
  const [sheet, openSheet] = useState<'buy' | 'info' | null>(null);
  const setSheet = (next: typeof sheet) => {
    openSheet(next);
    onSheet(!!next);
  };
  const { id, product } = ad;
  useEffect(() => {
    if (active) adsApi.record(id, 'visto');
  }, [active, id]);
  const buy = () => {
    adsApi.record(id, 'abierto');
    setSheet('buy');
  };
  const hide = () => {
    adsApi.record(id, 'oculto');
    setSheet(null);
    onHide(id);
  };
  const close = () => setSheet(null);
  return (
    <View style={{ gap: space[2], maxWidth: CARD_MAX }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('social.ads.label')}. ${t('social.ads.why')}`}
        hitSlop={space[3]}
        onPress={() => setSheet('info')}
        style={{ alignSelf: 'flex-start' }}
      >
        <Badge label={t('social.ads.label')} />
      </Pressable>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[3],
          padding: space[3],
          borderRadius: radius.lg,
          backgroundColor: colors.surface1,
        }}
      >
        <ProductPhoto product={product} style={PHOTO} />
        <View style={{ flex: 1, gap: space[2] }}>
          <View>
            <Text variant="label" numberOfLines={2}>
              {product.name}
            </Text>
            <Text variant="bodySm" tone="inkMuted" numberOfLines={1}>
              {[euros(product.priceCents), product.venueName].join(' · ')}
            </Text>
            {product.shippingCents === undefined ? null : (
              // Lo que cuesta no se corta, tampoco con letra grande.
              <Text variant="bodySm" tone="inkMuted">
                {shipping(product.shippingCents)}
              </Text>
            )}
          </View>
          <Button
            label={t('social.ads.buy')}
            accessibilityLabel={t('social.ads.buyName', { name: product.name })}
            icon="carrito"
            small
            onPress={buy}
          />
        </View>
      </View>
      <SheetGroup>
        {sheet === 'buy' ? <ProductSheet product={product} onClose={close} /> : null}
      </SheetGroup>
      {sheet === 'info' ? <AdInfoSheet ad={ad} onClose={close} onHide={hide} /> : null}
    </View>
  );
}
