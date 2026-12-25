import { PRODUCT_REVIEW_MAX, STARS_MAX, type ProductReviews } from '@lumen/contracts';
import { Button, Text, space, useTheme } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { RatingSheet } from '@/shell/RatingSheet';
import { useFormatDate } from '@/shell/useFormatDate';
import { tiendaApi } from './api';
import { ReportSheet } from './ReportSheet';

type Review = ProductReviews['reviews'][number];

/** Una opinión entera: las estrellas (también las que faltan), la fecha y el texto sin cortar. */
function ReviewRow({ review, onReport }: { review: Review; onReport: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const date = useFormatDate({ dateStyle: 'medium' })(review.updatedAt);
  const stars = '★'.repeat(review.stars) + '☆'.repeat(STARS_MAX - review.stars);
  const facts = [
    date,
    review.mine && t('tienda.myReview'),
    review.returned && t('tienda.reviewReturned'),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View
      style={{
        gap: space[1],
        paddingVertical: space[3],
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <View
        accessible
        accessibilityLabel={[
          t('common.rating.starsCount', { count: review.stars }),
          facts,
          review.text,
        ]
          .filter(Boolean)
          .join('. ')}
        style={{ gap: space[1] }}
      >
        <Text>{stars}</Text>
        <Text variant="bodySm" tone="inkMuted">
          {facts}
        </Text>
        {review.text ? <Text>{review.text}</Text> : null}
      </View>
      {review.mine ? null : (
        <View style={{ marginLeft: -space[2] }}>
          <Button label={t('tienda.reportShort')} variant="ghost" small onPress={onReport} />
        </View>
      )}
    </View>
  );
}

/** Opiniones de quien lo ha recibido, sin su nombre, y dejar, cambiar o borrar la propia (TIE-05). */
export function Reviews({
  productId,
  writeNow,
  onReviewed,
}: {
  productId: string;
  /** Se viene del pedido a opinar: la hoja se abre sola. */
  writeNow: boolean;
  onReviewed: () => void;
}) {
  const { t } = useTranslation();
  const { data, replace } = useFocusedResource(
    useCallback(() => tiendaApi.reviews(productId), [productId]),
  );
  const [sheet, setSheet] = useState<'write' | 'remove' | null>(writeNow ? 'write' : null);
  const [reported, setReported] = useState<string | null>(null);
  if (!data) return null;
  const mine = data.reviews.find((review) => review.mine);
  const close = () => setSheet(null);
  const changed = async (next: Promise<ProductReviews>) => {
    replace(await next);
    close();
    onReviewed();
  };
  const title = t(mine ? 'tienda.editReview' : 'tienda.writeReview');
  return (
    <ListSection
      title={t('tienda.reviews')}
      action={
        data.canReview ? (
          <Button label={title} variant="ghost" small onPress={() => setSheet('write')} />
        ) : undefined
      }
    >
      <Text variant="bodySm" tone="inkMuted">
        {t(data.reviews.length ? 'tienda.reviewsVerified' : 'tienda.noReviews')}
      </Text>
      {data.reviews.map((review) => (
        <ReviewRow key={review.id} review={review} onReport={() => setReported(review.id)} />
      ))}
      {sheet === 'write' && data.canReview ? (
        <RatingSheet
          title={title}
          commentMax={PRODUCT_REVIEW_MAX}
          initial={mine}
          extra={
            mine ? (
              <Button
                label={t('tienda.removeReview')}
                variant="ghost"
                block
                onPress={() => setSheet('remove')}
              />
            ) : undefined
          }
          onClose={close}
          onSend={(stars, text) => changed(tiendaApi.review(productId, { stars, text }))}
        />
      ) : null}
      {sheet === 'remove' ? (
        <ConfirmSheet
          title={t('tienda.removeReview')}
          text={t('tienda.removeReviewText')}
          onClose={close}
          onConfirm={() => changed(tiendaApi.removeReview(productId))}
        />
      ) : null}
      {reported ? (
        <ReportSheet kind="reviews" id={reported} onClose={() => setReported(null)} />
      ) : null}
    </ListSection>
  );
}
