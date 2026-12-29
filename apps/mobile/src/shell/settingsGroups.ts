import type { IconName } from '@lumen/ui';
import type { Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { modeList } from '@/pillars/names';
import { hasPlans } from '@/pillars/registry';
import { useSession } from '@/state/session';

interface SettingsEntry {
  icon: IconName;
  title: string;
  subtitle?: string;
  /** Con qué otras palabras se busca, separadas por espacios. */
  keywords?: string;
  href: Href;
}

export interface SettingsGroup {
  title: string;
  entries: SettingsEntry[];
}

/** Las pantallas de Ajustes (NUC-16), por grupos: su lista y la búsqueda de LUMEN enseñan las mismas. */
export function useSettingsGroups(): SettingsGroup[] {
  const { t } = useTranslation();
  const username = useSession((s) => s.account?.username);
  return [
    {
      title: t('settings.account'),
      entries: [
        {
          icon: 'perfil',
          title: t('settings.username'),
          subtitle: username ? `@${username}` : undefined,
          href: '/ajustes/usuario',
        },
        {
          icon: 'social',
          title: t('modes.privacyTitle'),
          subtitle: t('settings.modesSub', { modes: modeList(t) }),
          keywords: t('settings.keywords.modes'),
          href: '/ajustes/modos',
        },
        {
          icon: 'movil',
          title: t('contacts.title'),
          subtitle: t('contacts.sub'),
          keywords: t('settings.keywords.contact'),
          href: '/ajustes/contacto',
        },
        {
          icon: 'escudo-alerta',
          title: t('security.title'),
          subtitle: t('settings.securitySub'),
          keywords: t('settings.keywords.security'),
          href: '/seguridad',
        },
        {
          icon: 'candado',
          title: t('privacy.centerTitle'),
          subtitle: t('settings.privacySub'),
          keywords: t('settings.keywords.privacy'),
          href: '/privacidad',
        },
        ...(hasPlans()
          ? [{ icon: 'estrella', title: t('plus.title'), href: '/ajustes/plus' } as const]
          : []),
        { icon: 'compartir', title: t('invite.title'), href: '/ajustes/invitar' },
      ],
    },
    {
      title: t('settings.preferences'),
      entries: [
        {
          icon: 'notificacion',
          title: t('safety.notifications'),
          keywords: t('settings.keywords.notifications'),
          href: '/ajustes/notificaciones',
        },
        {
          icon: 'luna',
          title: t('settings.languageTheme'),
          keywords: t('settings.keywords.appearance'),
          href: '/ajustes/idioma',
        },
        {
          icon: 'ver',
          title: t('accessibility.title'),
          keywords: t('settings.keywords.accessibility'),
          href: '/ajustes/accesibilidad',
        },
      ],
    },
    {
      title: t('settings.help'),
      entries: [
        {
          icon: 'chat',
          title: t('support.title'),
          keywords: t('settings.keywords.support'),
          href: '/ayuda',
        },
        { icon: 'documento', title: t('legal.title'), href: '/legal' },
      ],
    },
  ];
}
