import { IconButton, Sheet, Switch, Text, space } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { pickDocument, pickFromGallery, takePhoto } from '@/messaging/media';
import type { OutgoingFile } from '@/messaging/runtime';
import type { ChatShortcut } from './useChatShortcuts';

/** Lo que tarda la hoja en cerrarse con su animación. */
const SHEET_CLOSE_MS = 400;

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
  /** Atajos a otros pilares, detrás de lo propio del chat. */
  shortcuts?: ChatShortcut[];
}

/** Compartir en un chat (m-msg-adjuntar, MSG-09 y MSG-36). */
export function AttachSheet({
  visible,
  onClose,
  onPick,
  onContact,
  onPoll,
  onEvent,
  shortcuts = [],
}: AttachSheetProps) {
  const { t } = useTranslation();
  const [hd, setHd] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  // «Ver una vez» no se queda puesto de un archivo al siguiente.
  useEffect(() => {
    if (visible) return;
    setHd(false);
    setViewOnce(false);
  }, [visible]);
  const options: ChatShortcut[] = [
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
    ...shortcuts,
  ];
  return (
    <Sheet visible={visible} title={t('messages.share')} onClose={onClose}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space[3] }}>
        {options.map((o) => (
          <View key={o.label} style={{ alignItems: 'center', gap: space[1], width: '25%' }}>
            <IconButton
              icon={o.icon}
              label={o.label}
              filled
              onPress={() => {
                onClose();
                // iOS descarta un selector (galería, cámara, documento) que se abre mientras la hoja
                // aún se está cerrando: se abre cuando ha terminado de bajar.
                setTimeout(o.run, SHEET_CLOSE_MS);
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
