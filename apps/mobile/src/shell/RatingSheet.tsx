import { STARS_MAX } from '@lumen/contracts';
import { Button, Icon, Sheet, StatusText, Text, TextField, size } from '@lumen/ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';

const STARS = Array.from({ length: STARS_MAX }, (_, i) => i + 1);

/** Hoja para valorar con estrellas y, donde alguien lo lee, un comentario opcional. */
export function RatingSheet({
  title,
  commentMax,
  initial,
  extra,
  sendLabel,
  onSend,
  onClose,
}: {
  title: string;
  /** Sin él, solo se piden estrellas. */
  commentMax?: number;
  initial?: { stars: number; text: string };
  /** Algo más bajo el botón de enviar (borrar la opinión). */
  extra?: ReactNode;
  /** Cómo se llama lo que se manda; si no se dice, «Enviar valoración». */
  sendLabel?: string;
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
    <Sheet visible title={title} onClose={onClose} busy={send.busy}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('common.rating.stars')}
        style={{ flexDirection: 'row' }}
      >
        {STARS.map((value) => (
          // Se reparten el ancho: las cinco caben en cualquier pantalla y con cualquier letra.
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={t('common.rating.value', { count: value })}
            accessibilityState={{ selected: stars === value }}
            onPress={() => setStars(value)}
            style={{
              flex: 1,
              minHeight: size.control,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="estrella" size={32} solid={!!stars && value <= stars} />
          </Pressable>
        ))}
      </View>
      {/* Siempre ocupa su línea: si apareciera al elegir, lo de abajo se movería bajo el dedo. */}
      <Text variant="bodySm" tone="inkMuted">
        {stars ? t('common.rating.value', { count: stars }) : t('common.rating.missing')}
      </Text>
      {commentMax ? (
        <TextField
          label={t('common.rating.comment')}
          help={t('common.optional')}
          value={text}
          onChangeText={setText}
          maxLength={commentMax}
          multiline
        />
      ) : null}
      <StatusText message={send.error} />
      <Button
        label={sendLabel ?? t('common.rating.send')}
        block
        loading={send.busy}
        onPress={stars ? () => void send.run() : undefined}
      />
      {extra}
    </Sheet>
  );
}
