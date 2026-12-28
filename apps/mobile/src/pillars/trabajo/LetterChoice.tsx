import { Chip, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { trabajoApi } from './api';

/**
 * Elegir una carta guardada al inscribirse (TRA-02): tocar una la copia al campo, donde aún se
 * puede retocar para esta oferta. Sin cartas guardadas no se pinta nada.
 */
export function LetterChoice({
  current,
  onPick,
}: {
  current: string;
  onPick: (text: string) => void;
}) {
  const { t } = useTranslation();
  const { data } = useResource(trabajoApi.letters);
  const [replacing, setReplacing] = useState<string | null>(null);
  if (!data?.letters.length) return null;
  // Lo escrito a mano no se pierde por un toque; otra carta guardada se cambia sin preguntar.
  const written = current.trim() && !data.letters.some((letter) => letter.text === current);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('trabajo.letters.pick')}>
      <Text variant="label">{t('trabajo.letters.pick')}</Text>
      <HorizontalRow>
        {data.letters.map((letter) => (
          <Chip
            key={letter.id}
            label={letter.title}
            selected={current === letter.text}
            onPress={() => (written ? setReplacing(letter.text) : onPick(letter.text))}
          />
        ))}
      </HorizontalRow>
      {replacing === null ? null : (
        <ConfirmSheet
          title={t('trabajo.letters.replace')}
          text={t('trabajo.letters.replaceText')}
          confirmLabel={t('trabajo.letters.replaceAction')}
          onConfirm={async () => {
            onPick(replacing);
            setReplacing(null);
          }}
          onClose={() => setReplacing(null)}
        />
      )}
    </View>
  );
}
