import { STARS_MAX, type ProductReviews } from '@lumen/contracts';
import { Button, StatusText, Text, space, useTheme } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { useFormatDate } from '@/shell/useFormatDate';
import { tiendaApi } from './api';
import { ReportSheet } from './ReportSheet';
import { ReviewSheet, myReview } from './ReviewSheet';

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
        accessibilityLabel={[t('common.rating.value', { count: review.stars }), facts, review.text]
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
export function Reviews({ productId, onReviewed }: { productId: string; onReviewed: () => void }) {
  const { t } = useTranslation();
  const { data, failed, reload, replace } = useFocusedResource(
    useCallback(() => tiendaApi.reviews(productId), [productId]),
  );
  const [writing, setWriting] = useState(false);
  const [done, setDone] = useState<'saved' | 'removed' | null>(null);
  const [reported, setReported] = useState<string | null>(null);
  if (!data) return failed ? <LoadError onRetry={reload} /> : null;
  return (
    <ListSection
      title={t('tienda.reviews')}
      action={
        data.canReview ? (
          <Button
            label={t(myReview(data) ? 'tienda.editReview' : 'tienda.writeReview')}
            variant="ghost"
            small
            onPress={() => setWriting(true)}
          />
        ) : undefined
      }
    >
      <StatusText tone="ink" message={done ? t(`tienda.reviewDone.${done}`) : null} />
      <Text variant="bodySm" tone="inkMuted">
        {t(data.reviews.length ? 'tienda.reviewsVerified' : 'tienda.noReviews')}
      </Text>
      {data.reviews.map((review) => (
        <ReviewRow key={review.id} review={review} onReport={() => setReported(review.id)} />
      ))}
      {writing ? (
        <ReviewSheet
          productId={productId}
          reviews={data}
          onClose={() => setWriting(false)}
          onChanged={(next, what) => {
            replace(next);
            setDone(what);
            setWriting(false);
            onReviewed();
          }}
        />
      ) : null}
      {reported ? (
        <ReportSheet kind="reviews" id={reported} onClose={() => setReported(null)} />
      ) : null}
    </ListSection>
  );
}
