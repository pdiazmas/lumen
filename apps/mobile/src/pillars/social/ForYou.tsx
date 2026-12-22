import { useTranslation } from 'react-i18next';
import { postsApi } from './api';
import { ImmersiveFeed } from './ImmersiveFeed';

const load = (cursor: string | null) => postsApi.feed('para-ti', cursor);

/**
 * «Para ti» a pantalla completa (SOC-11): fotos y vídeos recomendados para cada persona, uno tras
 * otro. Se abre al seguir bajando en Inicio.
 */
export default function ForYou() {
  const { t } = useTranslation();
  return (
    <ImmersiveFeed
      title={t('social.forYou')}
      load={load}
      empty={{ title: t('social.feedEmpty'), text: t('social.feedEmptyText') }}
    />
  );
}
