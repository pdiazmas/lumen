import {
  AD_ATTRIBUTION_DAYS,
  AD_COMMISSION_PERCENT,
  SHOP_COMMISSION_PERCENT,
  type Post,
  type VenueAd,
  type VenueAds as Venue,
} from '@lumen/contracts';
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  ListItem,
  SecurityAlert,
  Sheet,
  Switch,
  Text,
  TextField,
  radius,
  space,
  useTheme,
  StatusText,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection, SectionTitle } from '@/shell/ListSection';
import { plainText } from '@/shell/plainText';
import { ProductPhoto } from '@/shell/ProductSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { shareToSocial } from '@/shell/shareToSocial';
import { adsApi } from './api';
import { MediaImage } from './MediaImage';

/** Portada vertical de un reel, en miniatura. */
const COVER = { width: 54, height: 96 };
const FILL = { width: '100%', height: '100%' } as const;

const Cover = ({ post }: { post: Post }) =>
  post.media[0] ? <MediaImage id={post.media[0].id} poster style={FILL} /> : null;

/** Los que se enseñan sin buscar: con más, encontrar uno bajando no es práctico. */
const PRODUCTS_SHOWN = 12;
const PRODUCT_PHOTO = { width: 40, height: 50, borderRadius: radius.sm } as const;

/** Elegir el reel y lo que se compra en el anuncio nuevo. */
function NewAdSheet({
  venue,
  venueId,
  shop,
  onClose,
  onCreated,
}: {
  venue: Venue;
  venueId: string;
  /** Es una tienda: las ventas del anuncio llevan comisión. */
  shop: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { colors } = useTheme();
  const [postId, setPostId] = useState(venue.reels[0]?.id ?? '');
  const [productId, setProductId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const products = venue.products.filter(({ name }) =>
    plainText(name).includes(plainText(search.trim())),
  );
  const shown = products.slice(0, PRODUCTS_SHOWN);
  const repeated = venue.ads.some((ad) => ad.post.id === postId && ad.product?.id === productId);
  const create = useAction(async () => {
    await adsApi.create(venueId, { postId, productId: productId! });
    await onCreated();
  });
  return (
    <Sheet
      visible
      title={t('social.ads.new')}
      onClose={onClose}
      busy={create.busy}
      footer={
        <>
          <StatusText message={create.error} />
          <Button
            label={t('social.ads.publish')}
            block
            loading={create.busy}
            onPress={productId && !repeated ? () => void create.run() : undefined}
          />
        </>
      }
    >
      <View style={{ gap: space[2] }}>
        <SectionTitle>{t('social.ads.pickReel')}</SectionTitle>
        <HorizontalRow>
          {venue.reels.map((reel, i) => {
            const chosen = reel.id === postId;
            const name = t('social.ads.reelNumber', { number: i + 1 });
            return (
              <Pressable
                key={reel.id}
                accessibilityRole="button"
                accessibilityLabel={reel.caption ? `${name}: ${reel.caption}` : name}
                accessibilityState={{ selected: chosen }}
                aria-pressed={chosen}
                onPress={() => setPostId(reel.id)}
                style={{
                  ...COVER,
                  borderRadius: radius.md,
                  borderWidth: 2,
                  borderColor: chosen ? colors.ink : 'transparent',
                  backgroundColor: colors.surface2,
                  overflow: 'hidden',
                }}
              >
                <Cover post={reel} />
                {chosen ? (
                  <View style={{ position: 'absolute', right: space[1], bottom: space[1] }}>
                    <Icon name="confirmar" size={16} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </HorizontalRow>
      </View>
      {venue.products.length > PRODUCTS_SHOWN ? (
        <TextField
          label={t('social.ads.searchProduct')}
          search
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          maxLength={40}
        />
      ) : null}
      <ListSection radiogroup title={t('social.ads.pickProduct')}>
        {products.length ? null : <Text tone="inkMuted">{t('social.ads.noMatch')}</Text>}
        {shown.map((product, i) => (
          <ListItem
            key={product.id}
            leading={
              product.photoId ? <ProductPhoto product={product} style={PRODUCT_PHOTO} /> : undefined
            }
            title={product.name}
            subtitle={euros(product.priceCents)}
            selected={product.id === productId}
            last={i === shown.length - 1}
            onPress={() => setProductId(product.id)}
          />
        ))}
      </ListSection>
      <Text variant="bodySm" tone="inkMuted">
        {[
          t(repeated ? 'social.ads.repeated' : 'social.ads.newText'),
          shop &&
            !repeated &&
            t('social.ads.commission', {
              total: SHOP_COMMISSION_PERCENT + AD_COMMISSION_PERCENT,
              base: SHOP_COMMISSION_PERCENT,
              extra: AD_COMMISSION_PERCENT,
              count: AD_ATTRIBUTION_DAYS,
            }),
        ]
          .filter(Boolean)
          .join(' ')}
      </Text>
    </Sheet>
  );
}

/** Un anuncio con sus cifras, si sale o por qué no, y encenderlo o pararlo. */
function AdRow({
  ad,
  shop,
  last,
  busy,
  onToggle,
  onRemove,
}: {
  ad: VenueAd;
  shop: boolean;
  last: boolean;
  busy: boolean;
  onToggle: (active: boolean) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { colors } = useTheme();
  const { product, state } = ad;
  const name = product?.name ?? t('social.ads.soldOut');
  const facts = [
    t(`social.ads.state.${state}`),
    t('social.ads.views', { count: ad.views }),
    t('social.ads.opens', { count: ad.opens }),
    shop && t('social.ads.sales', { count: ad.sales, amount: euros(ad.salesCents) }),
    ad.commissionCents > 0 && t('social.ads.commissionPaid', { amount: euros(ad.commissionCents) }),
  ];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
      <View
        style={{
          ...COVER,
          borderRadius: radius.md,
          overflow: 'hidden',
          backgroundColor: colors.surface2,
        }}
      >
        <Cover post={ad.post} />
      </View>
      <View style={{ flex: 1 }}>
        <Switch
          label={name}
          description={facts.filter(Boolean).join(' · ')}
          value={ad.active}
          disabled={busy}
          onChange={onToggle}
          last={last}
        />
      </View>
      <IconButton icon="papelera" label={t('social.ads.removeOne', { name })} onPress={onRemove} />
    </View>
  );
}

/**
 * «Anuncios en reels» de un restaurante o una tienda (EMP-06): los que tiene, cuánto se han visto y
 * crear otro con un reel propio y algo de lo que vende.
 */
export default function VenueAds() {
  const { t } = useTranslation();
  const {
    id,
    nombre = '',
    tipo,
  } = useLocalSearchParams<{
    id: string;
    nombre?: string;
    tipo?: string;
  }>();
  const shop = tipo === 'tienda';
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => adsApi.ofVenue(id), [id]),
  );
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const toggle = useAction(async (adId: string, active: boolean) => {
    await adsApi.setActive(adId, active);
    await reload();
  });
  const ready = !!data?.reels.length && !!data.products.length;
  // El reel de un restaurante tiene que etiquetarlo; el de una tienda puede ser cualquiera suyo.
  const newReel = () =>
    shop ? router.push('/social/crear') : shareToSocial({ kind: 'restaurante', id }, nombre);
  const noReels = shop ? 'social.ads.noShopReels' : 'social.ads.noReels';
  const missingText = data?.products.length ? noReels : 'social.ads.noProducts';
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing}
      header={<ScreenHeader title={t('social.ads.title')} leading={<BackButton />} />}
      footer={
        ready ? (
          <Button
            label={t('social.ads.new')}
            icon="anadir"
            block
            onPress={() => setCreating(true)}
          />
        ) : data?.products.length ? (
          <Button label={t('social.ads.recordReel')} icon="video" block onPress={newReel} />
        ) : undefined
      }
    >
      {data?.privateAccount ? (
        <SecurityAlert
          tone="info"
          title={t('social.ads.privateTitle')}
          text={t('social.ads.privateText')}
        />
      ) : null}
      {data && !data.ads.length ? (
        <EmptyState
          icon="video"
          title={t('social.ads.empty')}
          text={t(ready ? 'social.ads.emptyText' : missingText)}
        />
      ) : null}
      <StatusText message={toggle.error} />
      {data?.ads.map((ad, i) => (
        <AdRow
          key={ad.id}
          ad={ad}
          shop={shop}
          busy={toggle.busy}
          last={i === data.ads.length - 1}
          onToggle={(active) => void toggle.run(ad.id, active)}
          onRemove={() => setRemoving(ad.id)}
        />
      ))}
      {data && creating ? (
        <NewAdSheet
          venue={data}
          venueId={id}
          shop={shop}
          onClose={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            await reload();
          }}
        />
      ) : null}
      {removing ? (
        <ConfirmSheet
          title={t('social.ads.remove')}
          text={t('social.ads.removeText')}
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await adsApi.remove(removing);
            setRemoving(null);
            await reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
