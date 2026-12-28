import { PRODUCT_REVIEW_MAX, type ProductReviews } from '@lumen/contracts';
import { Button, Sheet, Text } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { RatingSheet } from '@/shell/RatingSheet';
import { tiendaApi } from './api';

type Review = ProductReviews['reviews'][number];

export const myReview = (reviews: Review[]) => reviews.find((review) => review.mine);

/** Dejar, cambiar o borrar la opinión propia de un producto (TIE-05). */
export function ReviewSheet({
  productId,
  mine,
  onChanged,
  onClose,
}: {
  productId: string;
  /** La que ya tiene, si la hay. */
  mine?: Review;
  onChanged: (what: 'saved' | 'removed') => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [removing, setRemoving] = useState(false);
  if (removing) {
    return (
      <ConfirmSheet
        title={t('tienda.removeReview')}
        text={t('tienda.removeReviewText')}
        onClose={() => setRemoving(false)}
        onConfirm={async () => {
          await tiendaApi.removeReview(productId);
          onChanged('removed');
        }}
      />
    );
  }
  return (
    <RatingSheet
      title={t(mine ? 'tienda.editReview' : 'tienda.writeReview')}
      commentMax={PRODUCT_REVIEW_MAX}
      initial={mine}
      sendLabel={t('tienda.publishReview')}
      extra={
        mine ? (
          <Button
            label={t('tienda.removeReview')}
            variant="ghost"
            block
            onPress={() => setRemoving(true)}
          />
        ) : undefined
      }
      onClose={onClose}
      onSend={async (stars, text) => {
        await tiendaApi.review(productId, { stars, text });
        onChanged('saved');
      }}
    />
  );
}

/** Lo mismo desde el pedido, sin pasar por la ficha: se opina aunque ya no esté a la venta. */
export function ReviewFromOrder({
  productId,
  ...sheet
}: Omit<Parameters<typeof ReviewSheet>[0], 'mine'>) {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(
    useCallback(() => tiendaApi.reviews(productId), [productId]),
  );
  if (data) {
    return <ReviewSheet productId={productId} mine={myReview(data.reviews)} {...sheet} />;
  }
  return (
    <Sheet visible title={t('tienda.writeReview')} onClose={sheet.onClose}>
      <Text tone="inkMuted">{t(failed ? 'errors.offline' : 'common.loading')}</Text>
      {failed ? (
        <Button label={t('common.retry')} variant="secondary" onPress={() => void reload()} />
      ) : null}
    </Sheet>
  );
}
