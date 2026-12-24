import { Chip, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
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
  if (!data?.letters.length) return null;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('trabajo.letters.pick')}>
      <Text variant="label">{t('trabajo.letters.pick')}</Text>
      <HorizontalRow>
        {data.letters.map((letter) => (
          <Chip
            key={letter.id}
            label={letter.title}
            selected={current === letter.text}
            onPress={() => onPick(letter.text)}
          />
        ))}
      </HorizontalRow>
    </View>
  );
}
