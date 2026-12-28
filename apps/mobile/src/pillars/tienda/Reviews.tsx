import { STARS_MAX, type ProductReviews } from '@lumen/contracts';
import { Button, Chip, StatusText, Text, space, useTheme, SheetGroup } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedList } from '@/api/useFocusedList';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { LoadMore } from '@/shell/LoadMore';
import { useFormatDate } from '@/shell/useFormatDate';
import { useIntlLocale } from '@/shell/useIntlLocale';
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

/** Con menos opiniones se leen todas de un vistazo y elegir por estrellas estorba. */
const FILTER_FROM = 5;

/** Cuántas hay de cada nota; tocar una deja solo esas. */
function Stars({
  counts,
  value,
  onChange,
}: {
  counts: number[];
  value?: number;
  onChange: (stars?: number) => void;
}) {
  const { t } = useTranslation();
  const whole = new Intl.NumberFormat(useIntlLocale());
  if (counts.reduce((sum, count) => sum + count, 0) < FILTER_FROM) return null;
  return (
    <HorizontalRow>
      <Chip label={t('tienda.allReviews')} selected={!value} onPress={() => onChange()} />
      {counts
        .map((count, i) => ({ stars: i + 1, count }))
        .filter(({ stars, count }) => count || stars === value)
        .reverse()
        .map(({ stars, count }) => (
          <Chip
            key={stars}
            label={t('tienda.starsCount', { stars, count: whole.format(count) })}
            accessibilityLabel={`${t('common.rating.value', { count: stars })}: ${whole.format(count)}`}
            selected={value === stars}
            onPress={() => onChange(stars)}
          />
        ))}
    </HorizontalRow>
  );
}

/** Opiniones de quien lo ha recibido, sin su nombre, y dejar, cambiar o borrar la propia (TIE-05). */
export function Reviews({ productId, onReviewed }: { productId: string; onReviewed: () => void }) {
  const { t } = useTranslation();
  const [stars, setStars] = useState<number>();
  const list = useFocusedList(
    useCallback(
      async (after?: string) => {
        const { reviews, nextPage, ...rest } = await tiendaApi.reviews(productId, {
          page: Number(after ?? 0),
          stars,
        });
        return { items: reviews, next: nextPage === null ? undefined : String(nextPage), ...rest };
      },
      [productId, stars],
    ),
  );
  // Al elegir otras estrellas, el recuento sigue a la vista mientras llegan.
  const [summary, setSummary] = useState(list.first);
  if (list.first && list.first !== summary) setSummary(list.first);
  const [writing, setWriting] = useState(false);
  const [done, setDone] = useState<'saved' | 'removed' | null>(null);
  const [reported, setReported] = useState<string | null>(null);
  if (!summary) return list.failed ? <LoadError onRetry={list.reload} /> : null;
  const reviews = list.items ?? [];
  const mine = myReview(reviews);
  return (
    <ListSection
      title={t('tienda.reviews')}
      action={
        summary.canReview && !stars ? (
          <Button
            label={t(mine ? 'tienda.editReview' : 'tienda.writeReview')}
            variant="ghost"
            small
            onPress={() => setWriting(true)}
          />
        ) : undefined
      }
    >
      <StatusText tone="ink" message={done ? t(`tienda.reviewDone.${done}`) : null} />
      <Text variant="bodySm" tone="inkMuted">
        {t(reviews.length || stars ? 'tienda.reviewsVerified' : 'tienda.noReviews')}
      </Text>
      <Stars counts={summary.counts} value={stars} onChange={setStars} />
      {list.items ? null : list.failed ? (
        <LoadError onRetry={list.reload} />
      ) : (
        <Text tone="inkMuted">{t('common.loading')}</Text>
      )}
      {reviews.map((review) => (
        <ReviewRow key={review.id} review={review} onReport={() => setReported(review.id)} />
      ))}
      <LoadMore {...list} />
      <SheetGroup>
        {writing ? (
          <ReviewSheet
            productId={productId}
            mine={mine}
            onClose={() => setWriting(false)}
            onChanged={(what) => {
              void list.reload();
              setDone(what);
              setWriting(false);
              onReviewed();
            }}
          />
        ) : null}
      </SheetGroup>
      {reported ? (
        <ReportSheet kind="reviews" id={reported} onClose={() => setReported(null)} />
      ) : null}
    </ListSection>
  );
}
