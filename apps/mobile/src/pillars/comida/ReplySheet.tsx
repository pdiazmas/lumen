import { REVIEW_TEXT_MAX, type Review } from '@lumen/contracts';
import { Button, Sheet, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { comidaApi } from './api';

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
    await comidaApi.replyReview(review.id, text.trim());
    await onSaved();
  });
  return (
    <Sheet visible title={t('comida.owner.reply')} onClose={onClose}>
      <TextField
        label={t('comida.owner.replyLabel')}
        help={t('comida.owner.replyHelp')}
        value={text}
        onChangeText={setText}
        maxLength={REVIEW_TEXT_MAX}
        multiline
        autoFocus
      />
      {save.error ? <Text tone="danger">{save.error}</Text> : null}
      <Button label={t('common.save')} block loading={save.busy} onPress={() => void save.run()} />
    </Sheet>
  );
}
