import { pickLanguage } from '@lumen/i18n';
import { ListItem, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { ListSection } from '@/shell/ListSection';
import { bytesFromBase64, shareFile } from '@/shell/shareFile';
import { trabajoApi } from './api';

/**
 * Documentos del perfil (TRA-02): el CV en PDF, que monta el servidor con el perfil guardado, y
 * las cartas de presentación.
 */
export function ProfileDocuments() {
  const { t, i18n } = useTranslation();
  const download = useAction(async () => {
    const cv = await trabajoApi.cv(pickLanguage([i18n.language]));
    await shareFile({
      name: cv.fileName,
      mimeType: 'application/pdf',
      uti: 'com.adobe.pdf',
      content: bytesFromBase64(cv.base64),
    });
  });
  return (
    <ListSection title={t('trabajo.documents')}>
      <ListItem
        icon="descargar"
        title={t('trabajo.cv.download')}
        subtitle={download.error ?? t('trabajo.cv.text')}
        onPress={download.busy ? undefined : () => void download.run()}
      />
      <ListItem
        icon="documento"
        title={t('trabajo.letters.title')}
        subtitle={t('trabajo.letters.subtitle')}
        chevron
        last
        onPress={() => router.push('/trabajo/cartas')}
      />
      {download.busy ? <Text tone="inkMuted">{t('trabajo.cv.making')}</Text> : null}
    </ListSection>
  );
}
