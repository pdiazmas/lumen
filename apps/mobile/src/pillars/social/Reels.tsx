import { IconButton } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { postsApi } from './api';
import { ImmersiveFeed } from './ImmersiveFeed';

/** Reels: vídeos verticales recomendados, uno tras otro (m-soc-reels, SOC-05). */
export default function Reels() {
  const { t } = useTranslation();
  return (
    <ImmersiveFeed
      title={t('social.reels')}
      load={postsApi.reels}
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
