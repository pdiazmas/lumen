import { IconButton, Sheet, Switch, Text, space, type IconName } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { pickDocument, pickFromGallery, takePhoto } from '@/messaging/media';
import type { OutgoingFile } from '@/messaging/runtime';

interface AttachSheetProps {
  visible: boolean;
  onClose: () => void;
  /**
   * Recibe cómo elegir el archivo y si es de una sola vez; quien lo llama lo envía y muestra los
   * errores.
   */
  onPick: (pick: () => Promise<OutgoingFile | null>, viewOnce: boolean) => void;
  onContact: () => void;
  onPoll: () => void;
  onEvent: () => void;
}

/** Compartir en un chat (m-msg-adjuntar, MSG-09 y MSG-36). */
export function AttachSheet({
  visible,
  onClose,
  onPick,
  onContact,
  onPoll,
  onEvent,
}: AttachSheetProps) {
  const { t } = useTranslation();
  const [hd, setHd] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const options: { icon: IconName; label: string; run: () => void }[] = [
    {
      icon: 'galeria',
      label: t('messages.gallery'),
      run: () => onPick(() => pickFromGallery(hd), viewOnce),
    },
    {
      icon: 'camara',
      label: t('messages.camera'),
      run: () => onPick(() => takePhoto(hd), viewOnce),
    },
    {
      icon: 'documento',
      label: t('messages.document'),
      run: () => onPick(() => pickDocument(hd), false),
    },
    { icon: 'perfil', label: t('messages.contact'), run: onContact },
    { icon: 'encuesta', label: t('messages.poll'), run: onPoll },
    { icon: 'calendario', label: t('messages.event'), run: onEvent },
  ];
  return (
    <Sheet visible={visible} title={t('messages.share')} onClose={onClose}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space[3] }}>
        {options.map((o) => (
          <View key={o.icon} style={{ alignItems: 'center', gap: space[1], width: '25%' }}>
            <IconButton
              icon={o.icon}
              label={o.label}
              filled
              onPress={() => {
                onClose();
                o.run();
              }}
            />
            <Text variant="caption" tone="inkMuted" importantForAccessibility="no">
              {o.label}
            </Text>
          </View>
        ))}
      </View>
      <Switch
        label={t('messages.hd')}
        description={t('messages.hdSub')}
        value={hd}
        onChange={setHd}
      />
      <Switch
        label={t('messages.viewOnce')}
        description={t('messages.viewOnceSub')}
        value={viewOnce}
        onChange={setViewOnce}
        last
      />
    </Sheet>
  );
}
