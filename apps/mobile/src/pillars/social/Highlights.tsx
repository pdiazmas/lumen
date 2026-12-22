import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {} from 'react-native';
import { storiesApi } from './api';
import { StoryBubble } from './StoryBubble';
import { useFocusedResource } from '@/api/useFocusedResource';
import { HorizontalRow } from '@/shell/HorizontalRow';

/** Destacadas bajo los botones del perfil (m-soc-perfil, SOC-09); en el propio, «Nueva». */
export function Highlights({ accountId, own }: { accountId: string; own?: boolean }) {
  const { t } = useTranslation();
  const load = useCallback(() => storiesApi.highlights(accountId), [accountId]);
  const { data } = useFocusedResource(load);
  const highlights = data?.highlights ?? [];
  if (!own && !highlights.length) return null;
  return (
    <HorizontalRow>
      {own ? (
        <StoryBubble
          name={t('social.newHighlight')}
          label={t('social.newHighlight')}
          photo="nueva"
          onPress={() => router.push('/social/destacada')}
        />
      ) : null}
      {highlights.map((h) => (
        <StoryBubble
          key={h.id}
          name={h.title}
          label={h.title}
          photo={h.cover}
          ring
          onPress={() =>
            router.push({ pathname: '/social/historias', params: { destacada: h.id } })
          }
        />
      ))}
    </HorizontalRow>
  );
}
