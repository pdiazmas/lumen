import { LUMEN_TAG_KINDS } from '@lumen/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { discoveryApi } from './api';
import { PostList } from './PostList';

/**
 * Publicaciones que etiquetan un restaurante o una oferta (SOC-21, SOC-23): las fotos de quienes han
 * estado, de la más reciente a la más antigua.
 */
export default function Tagged() {
  const { t } = useTranslation();
  const {
    tipo,
    id,
    nombre = '',
  } = useLocalSearchParams<{
    tipo: string;
    id: string;
    nombre?: string;
  }>();
  const kind = LUMEN_TAG_KINDS.find((k) => k === tipo) ?? 'restaurante';
  const load = useCallback(
    (cursor: string | null) => discoveryApi.lumenTagged({ kind, id }, cursor),
    [kind, id],
  );
  return (
    <Screen header={<ScreenHeader title={nombre} leading={<BackButton />} />}>
      <PostList
        grid
        load={load}
        empty={{ title: t('social.noPosts'), text: t('social.lumenTag.emptyText') }}
      />
    </Screen>
  );
}
