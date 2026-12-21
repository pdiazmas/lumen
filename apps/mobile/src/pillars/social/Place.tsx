import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { discoveryApi } from './api';
import { PostList } from './PostList';

/** Publicaciones de un lugar, de la más reciente a la más antigua (SOC-12). */
export default function Place() {
  const { t } = useTranslation();
  const { nombre = '' } = useLocalSearchParams<{ nombre: string }>();
  const load = useCallback((cursor: string | null) => discoveryApi.place(nombre, cursor), [nombre]);
  return (
    <Screen header={<ScreenHeader title={nombre} leading={<BackButton />} />}>
      <PostList grid load={load} empty={{ title: t('social.noPosts') }} />
    </Screen>
  );
}
