import type { ReelsScope } from '@lumen/contracts';
import { IconButton } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { adsApi, postsApi } from './api';
import { ImmersiveFeed } from './ImmersiveFeed';

/**
 * Reels (m-soc-reels, SOC-05): vídeos verticales, uno tras otro; arriba se elige entre los
 * recomendados y los de las cuentas que se siguen. Cada pocos reels sale un anuncio (EMP-06).
 */
export default function Reels() {
  const { t } = useTranslation();
  const [scope, setScope] = useState<ReelsScope>('para-ti');
  const load = useCallback((cursor: string | null) => postsApi.reels(scope, cursor), [scope]);
  return (
    <ImmersiveFeed
      key={scope}
      title={t('social.reels')}
      tabs={{
        items: [
          { key: 'para-ti', label: t('social.forYou') },
          { key: 'siguiendo', label: t('social.followingFeed') },
        ],
        active: scope,
        onChange: (key) => setScope(key as ReelsScope),
      }}
      load={load}
      loadAds={adsApi.forReels}
      empty={{ title: t('social.noReels'), text: t('social.noReelsText') }}
      actions={
        <IconButton
          icon="camara"
          label={t('social.camera')}
          onPress={() => router.push('/social/camara')}
        />
      }
    />
  );
}
