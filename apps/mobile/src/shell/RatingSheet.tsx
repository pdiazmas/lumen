import { STARS_MAX } from '@lumen/contracts';
import { Button, Chip, Sheet, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';

const STARS = Array.from({ length: STARS_MAX }, (_, i) => i + 1);

/** Hoja para valorar con estrellas y un comentario opcional: una empresa, una persona, un restaurante. */
export function RatingSheet({
  title,
  commentMax,
  initial,
  onSend,
  onClose,
}: {
  title: string;
  commentMax: number;
  initial?: { stars: number; text: string };
  onSend: (stars: number, text: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [stars, setStars] = useState<number | null>(initial?.stars ?? null);
  const [text, setText] = useState(initial?.text ?? '');
  const send = useAction(async () => {
    if (stars) await onSend(stars, text);
  });
  return (
    <Sheet visible title={title} onClose={onClose}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('common.rating.stars')}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}
      >
        {STARS.map((value) => (
          <Chip
            key={value}
            label={String(value)}
            accessibilityLabel={t('common.rating.value', { count: value })}
            icon="estrella"
            selected={stars === value}
            onPress={() => setStars(value)}
          />
        ))}
      </View>
      <TextField
        label={t('common.rating.comment')}
        help={t('common.optional')}
        value={text}
        onChangeText={setText}
        maxLength={commentMax}
        multiline
      />
      {send.error ? <Text tone="danger">{send.error}</Text> : null}
      <Button
        label={t('common.rating.send')}
        block
        loading={send.busy}
        onPress={stars ? () => void send.run() : undefined}
      />
    </Sheet>
  );
}
