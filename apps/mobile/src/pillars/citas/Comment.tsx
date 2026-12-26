import { ListItem, Text, type LmTextProps } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isOffensive } from '@/messaging/offensive';

/**
 * El mensaje de un me gusta. Es el primer texto que llega de alguien desconocido: si parece
 * ofensivo, se oculta hasta tocarlo, como en el chat (CIT-21).
 */
export function Comment({ text, ...style }: { text: string } & Omit<LmTextProps, 'children'>) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  if (!shown && isOffensive(text)) {
    return (
      <ListItem
        icon="ocultar"
        title={t('messages.hiddenOffensive')}
        fullText
        last
        onPress={() => setShown(true)}
      />
    );
  }
  return <Text {...style}>{t('citas.quoted', { text })}</Text>;
}
