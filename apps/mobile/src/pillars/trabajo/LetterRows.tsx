import type { CoverLetter } from '@lumen/contracts';
import { IconButton, ListItem } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Las cartas guardadas, cada una con su botón de borrar. */
export function LetterRows({
  letters,
  onRemove,
}: {
  letters: CoverLetter[];
  onRemove: (letter: CoverLetter) => void;
}) {
  const { t } = useTranslation();
  return (
    <View>
      {letters.map((letter, i) => (
        <ListItem
          key={letter.id}
          icon="documento"
          title={letter.title}
          subtitle={letter.text}
          trailing={
            <IconButton
              icon="papelera"
              label={t('trabajo.letters.delete', { name: letter.title })}
              onPress={() => onRemove(letter)}
            />
          }
          last={i === letters.length - 1}
        />
      ))}
    </View>
  );
}
