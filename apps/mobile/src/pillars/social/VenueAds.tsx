import type { Post, VenueAd, VenueAds as Venue } from '@lumen/contracts';
import {
  Button,
  EmptyState,
  IconButton,
  SecurityAlert,
  Sheet,
  Switch,
  Text,
  radius,
  space,
  useTheme,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ErrorText } from '@/shell/ErrorText';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { SectionTitle } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { shareToSocial } from '@/shell/shareToSocial';
import { adsApi } from './api';
import { MediaImage } from './MediaImage';

/** Portada vertical de un reel, en miniatura. */
const COVER = { width: 54, height: 96 };
const FILL = { width: '100%', height: '100%' } as const;

const Cover = ({ post }: { post: Post }) =>
  post.media[0] ? <MediaImage id={post.media[0].id} poster style={FILL} /> : null;

/** Elegir el reel y lo que se compra en el anuncio nuevo. */
function NewAdSheet({
  venue,
  venueId,
  onClose,
  onCreated,
}: {
  venue: Venue;
  venueId: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { colors } = useTheme();
  const [postId, setPostId] = useState(venue.reels[0]?.id ?? '');
  const [productId, setProductId] = useState<string | null>(null);
  const repeated = venue.ads.some((ad) => ad.post.id === postId && ad.product?.id === productId);
  const products = new Map(venue.products.map((product) => [product.id, product]));
  const create = useAction(async () => {
    await adsApi.create(venueId, { postId, productId: productId! });
    await onCreated();
  });
  return (
    <Sheet visible title={t('social.ads.new')} onClose={onClose}>
      <View style={{ gap: space[2] }} accessibilityRole="radiogroup">
        <SectionTitle>{t('social.ads.pickReel')}</SectionTitle>
        <HorizontalRow>
          {venue.reels.map((reel, i) => (
            <Pressable
              key={reel.id}
              accessibilityRole="radio"
              accessibilityLabel={reel.caption || t('social.ads.reelNumber', { number: i + 1 })}
              accessibilityState={{ checked: reel.id === postId }}
              onPress={() => setPostId(reel.id)}
              style={{
                ...COVER,
                borderRadius: radius.md,
                borderWidth: 2,
                borderColor: reel.id === postId ? colors.ink : 'transparent',
                backgroundColor: colors.surface2,
                overflow: 'hidden',
              }}
            >
              <Cover post={reel} />
            </Pressable>
          ))}
        </HorizontalRow>
      </View>
      <Choice
        title={t('social.ads.pickProduct')}
        options={[...products.keys()]}
        value={productId}
        label={(id) => {
          const product = products.get(id)!;
          return `${product.name} · ${euros(product.priceCents)}`;
        }}
        onChange={setProductId}
      />
      <Text variant="bodySm" tone="inkMuted">
        {t(repeated ? 'social.ads.repeated' : 'social.ads.newText')}
      </Text>
      {create.error ? <ErrorText>{create.error}</ErrorText> : null}
      <Button
        label={t('social.ads.publish')}
        block
        loading={create.busy}
        onPress={productId && !repeated ? () => void create.run() : undefined}
      />
    </Sheet>
  );
}

/** Un anuncio con sus cifras, encendido o en pausa. */
function AdRow({
  ad,
  last,
  onToggle,
  onRemove,
}: {
  ad: VenueAd;
  last: boolean;
  onToggle: (active: boolean) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { product } = ad;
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
          label={product?.name ?? t('social.ads.soldOut')}
          description={`${t('social.ads.views', { count: ad.views })} · ${t('social.ads.opens', { count: ad.opens })}`}
          value={ad.active}
          onChange={onToggle}
          last={last}
        />
      </View>
      <IconButton
        icon="papelera"
        label={t('social.ads.removeOne', { name: product?.name ?? '' })}
        onPress={onRemove}
      />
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
      {toggle.error ? <ErrorText>{toggle.error}</ErrorText> : null}
      {data?.ads.map((ad, i) => (
        <AdRow
          key={ad.id}
          ad={ad}
          last={i === data.ads.length - 1}
          onToggle={(active) => void toggle.run(ad.id, active)}
          onRemove={() => setRemoving(ad.id)}
        />
      ))}
      {data && creating ? (
        <NewAdSheet
          venue={data}
          venueId={id}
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
