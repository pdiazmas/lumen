import { REVIEW_TEXT_MAX, type Review } from '@lumen/contracts';
import { Badge, Button, Card, EmptyState, Text, space } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { RatingSheet } from '@/shell/RatingSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { useRatingLabel } from './texts';

function ReviewCard({ review }: { review: Review }) {
  const { t } = useTranslation();
  const date = useFormatDate();
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Badge label={t('comida.stars', { count: review.stars })} icon="estrella" />
          <Text variant="bodySm" tone="inkMuted">
            {review.mine ? t('comida.yourReview') : t('comida.verifiedCustomer')} ·{' '}
            {date(review.updatedAt)}
          </Text>
        </View>
        {review.text ? <Text>{review.text}</Text> : null}
      </View>
    </Card>
  );
}

/**
 * Reseñas de un restaurante (COM-06): solo de quien ha recibido un pedido o ha ido con reserva, y
 * sin nombre. Quien puede escribir tiene el botón abajo; los demás ven por qué no.
 */
export default function Reviews() {
  const { t } = useTranslation();
  const ratingLabel = useRatingLabel();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, reload } = useResource(useCallback(() => comidaApi.reviews(id), [id]));
  const [writing, setWriting] = useState(false);
  const mine = data?.reviews.find((review) => review.mine);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('comida.reviews')} leading={<BackButton />} />}
      footer={
        data?.canReview ? (
          <Button
            label={t(mine ? 'comida.changeReview' : 'comida.writeReview')}
            variant="primary"
            block
            onPress={() => setWriting(true)}
          />
        ) : undefined
      }
    >
      {data?.rating ? (
        <Text variant="titleLg" accessibilityRole="header">
          {ratingLabel(data.rating)}
        </Text>
      ) : null}
      {data && !data.canReview ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('comida.reviewsOnlyCustomers')}
        </Text>
      ) : null}
      {data?.reviews.map((review) => (
        <ReviewCard key={review.id} review={review} />
      ))}
      {data && !data.reviews.length ? (
        <EmptyState
          icon="estrella"
          title={t('comida.noReviews')}
          text={t('comida.noReviewsText')}
        />
      ) : null}
      {writing ? (
        <RatingSheet
          title={t(mine ? 'comida.changeReview' : 'comida.writeReview')}
          commentMax={REVIEW_TEXT_MAX}
          initial={mine}
          onSend={async (stars, text) => {
            await comidaApi.saveReview(id, { stars, text });
            setWriting(false);
            await reload();
          }}
          onClose={() => setWriting(false)}
        />
      ) : null}
    </Screen>
  );
}
