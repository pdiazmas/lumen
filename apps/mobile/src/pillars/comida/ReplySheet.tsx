import { REVIEW_TEXT_MAX, type Review } from '@lumen/contracts';
import { Button, Sheet, StatusText, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { comidaApi } from './api';

const REPLY_ERRORS = {
  /** Se contesta a lo que se ha leído: si la reseña cambia entre medias, no se envía. */
  CONFLICT: 'comida.owner.replyChanged',
  FORBIDDEN: 'comida.owner.replyRemoved',
};

/** Respuesta pública del restaurante a una reseña (EMP-05); guardarla vacía la quita. */
export function ReplySheet({
  review,
  onSaved,
  onClose,
}: {
  review: Review;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(review.reply ?? '');
  const save = useAction(async () => {
    await comidaApi.replyReview(review.id, { text: text.trim(), seen: review.updatedAt });
    await onSaved();
  }, REPLY_ERRORS);
  return (
    <Sheet visible title={t('comida.owner.reply')} onClose={onClose} busy={save.busy}>
      <TextField
        label={t('comida.owner.replyLabel')}
        help={t('comida.owner.replyHelp')}
        value={text}
        onChangeText={setText}
        maxLength={REVIEW_TEXT_MAX}
        multiline
        autoFocus
      />
      <StatusText message={save.error} />
      <Button label={t('common.save')} block loading={save.busy} onPress={() => void save.run()} />
    </Sheet>
  );
}
