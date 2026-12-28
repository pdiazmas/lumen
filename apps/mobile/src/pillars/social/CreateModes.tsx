import { ModeSwitcher } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';

const ROUTES = {
  post: '/social/crear',
  story: '/social/nueva-historia',
  reel: { pathname: '/social/camara', params: { modo: 'reel' } },
} as const satisfies Record<string, Href>;

type CreateMode = keyof typeof ROUTES;

/** Qué se va a crear: el mismo selector en publicación e historia, para pasar de una a otra. */
export function CreateModes({ active }: { active: CreateMode }) {
  const { t } = useTranslation();
  return (
    <ModeSwitcher
      modes={[
        { key: 'post', label: t('social.modePost') },
        { key: 'story', label: t('social.modeStory') },
        { key: 'reel', label: t('social.modeReel') },
      ]}
      active={active}
      centered
      onChange={(mode) => {
        if (mode !== active) router.replace(ROUTES[mode as CreateMode]);
      }}
    />
  );
}
