import { REVIEW_TEXT_MAX, type Review } from '@lumen/contracts';
import { Badge, Button, Card, Chip, EmptyState, IconButton, Text, space } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedList } from '@/api/useFocusedList';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { LoadMore } from '@/shell/LoadMore';
import { RatingSheet } from '@/shell/RatingSheet';
import { ReportSheet } from '@/shell/ReportSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { ReplySheet } from './ReplySheet';
import { useRatingLabel } from './texts';

function ReviewCard({
  review,
  onRemove,
  onReply,
  onReport,
  onReportReply,
}: {
  review: Review;
  /** Borrarla, si es de quien mira. */
  onRemove: () => void;
  /** Contestarla, si quien mira lleva el restaurante. */
  onReply?: () => void;
  onReport: () => void;
  onReportReply: () => void;
}) {
  const { t } = useTranslation();
  const date = useFormatDate();
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}
        >
          <Badge label={t('comida.stars', { count: review.stars })} icon="estrella" />
          {/* Con letra grande baja de línea antes que quedarse en una columna. */}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: AUTHOR_MIN }}>
            <Text variant="bodySm" tone="inkMuted">
              {[
                review.mine && t('comida.yourReview'),
                review.from && t(`comida.reviewFrom.${review.from}`),
                date(review.updatedAt),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          {review.mine ? null : (
            <IconButton
              icon="escudo-alerta"
              label={t('moderation.reportReview')}
              onPress={onReport}
            />
          )}
        </View>
        {review.text ? <Text>{review.text}</Text> : null}
        {review.reply ? (
          <View style={{ gap: space[1], paddingLeft: space[3] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text variant="label" tone="inkMuted">
                  {t('comida.owner.replyFrom')}
                </Text>
              </View>
              {onReply ? null : (
                <IconButton
                  icon="escudo-alerta"
                  label={t('moderation.reportReply')}
                  onPress={onReportReply}
                />
              )}
            </View>
            <Text variant="bodySm">{review.reply}</Text>
          </View>
        ) : null}
        {review.mine ? (
          <View style={{ alignSelf: 'flex-start' }}>
            <Button label={t('comida.deleteReview')} variant="ghost" small onPress={onRemove} />
          </View>
        ) : null}
        {onReply ? (
          <View style={{ alignSelf: 'flex-start' }}>
            <Button
              label={t(review.reply ? 'comida.owner.changeReply' : 'comida.owner.reply')}
              icon="responder"
              accessibilityLabel={t(
                review.reply ? 'comida.owner.changeReplyTo' : 'comida.owner.replyTo',
                {
                  stars: t('comida.stars', { count: review.stars }),
                  date: date(review.updatedAt),
                },
              )}
              variant="secondary"
              small
              onPress={onReply}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/** Lo mínimo para que el autor y la fecha se lean de corrido. */
const AUTHOR_MIN = 140;

/**
 * Reseñas de un restaurante (COM-06): solo de quien ha recibido un pedido o tenía reserva, y sin
 * nombre. Quien puede escribir tiene el botón abajo, y a todos se les dice de quién son.
 */
export default function Reviews() {
  const { t } = useTranslation();
  const ratingLabel = useRatingLabel();
  const { id, responder } = useLocalSearchParams<{ id: string; responder?: string }>();
  const [pending, setPending] = useState(false);
  const list = useFocusedList(
    useCallback(
      async (before?: string) => {
        const { reviews, ...rest } = await comidaApi.reviews(id, {
          before,
          pending: pending ? '1' : undefined,
        });
        return { ...rest, items: reviews };
      },
      [id, pending],
    ),
  );
  const { first: data, failed, missing, reload } = list;
  const reviews = list.items ?? [];
  const [writing, setWriting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [replying, setReplying] = useState<Review | null>(null);
  const [reporting, setReporting] = useState<{ id: string; reply?: boolean } | null>(null);
  const mine = reviews.find((review) => review.mine);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      missing={missing}
      loading={!data && !failed}
      header={<ScreenHeader title={t('comida.reviews')} leading={<BackButton />} />}
      footer={
        data?.canReview && !responder ? (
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
      {data ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('comida.reviewsOnlyCustomers')}
        </Text>
      ) : null}
      {responder ? (
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Chip label={t('comida.all')} selected={!pending} onPress={() => setPending(false)} />
          <Chip
            label={t('comida.owner.unanswered')}
            selected={pending}
            onPress={() => setPending(true)}
          />
        </View>
      ) : null}
      {reviews.map((review) => (
        <ReviewCard
          key={review.id}
          review={review}
          onRemove={() => setRemoving(true)}
          onReport={() => setReporting({ id: review.id })}
          onReportReply={() => setReporting({ id: review.id, reply: true })}
          onReply={responder ? () => setReplying(review) : undefined}
        />
      ))}
      <LoadMore {...list} />
      {data && !reviews.length ? (
        <EmptyState
          icon="estrella"
          title={t(pending ? 'comida.owner.allAnswered' : 'comida.noReviews')}
          text={
            pending ? undefined : t(responder ? 'comida.noReviewsText' : 'comida.noReviewsGuest')
          }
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
      {removing ? (
        <ConfirmSheet
          title={t('comida.deleteReview')}
          text={t('comida.deleteReviewText')}
          danger
          onConfirm={async () => {
            await comidaApi.deleteReview(id);
            setRemoving(false);
            await reload();
          }}
          onClose={() => setRemoving(false)}
        />
      ) : null}
      {reporting ? (
        <ReportSheet
          title={t(reporting.reply ? 'moderation.reportReply' : 'moderation.reportReview')}
          onSend={(reason) =>
            (reporting.reply ? comidaApi.reportReply : comidaApi.reportReview)(reporting.id, {
              reason,
            })
          }
          onClose={() => setReporting(null)}
        />
      ) : null}
      {replying ? (
        <ReplySheet
          review={replying}
          onClose={() => setReplying(null)}
          onSaved={async () => {
            setReplying(null);
            await reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
