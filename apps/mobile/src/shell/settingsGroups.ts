import type { IconName } from '@lumen/ui';
import type { Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '@/state/session';

interface SettingsEntry {
  icon: IconName;
  title: string;
  subtitle?: string;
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
          subtitle: t('settings.modesSub'),
          href: '/ajustes/modos',
        },
        {
          icon: 'movil',
          title: t('contacts.title'),
          subtitle: t('contacts.sub'),
          href: '/ajustes/contacto',
        },
        {
          icon: 'escudo-alerta',
          title: t('security.title'),
          subtitle: t('settings.securitySub'),
          href: '/seguridad',
        },
        {
          icon: 'candado',
          title: t('privacy.centerTitle'),
          subtitle: t('settings.privacySub'),
          href: '/privacidad',
        },
        { icon: 'estrella', title: t('plus.title'), href: '/ajustes/plus' },
        { icon: 'compartir', title: t('invite.title'), href: '/ajustes/invitar' },
      ],
    },
    {
      title: t('settings.preferences'),
      entries: [
        {
          icon: 'notificacion',
          title: t('safety.notifications'),
          href: '/ajustes/notificaciones',
        },
        { icon: 'luna', title: t('settings.languageTheme'), href: '/ajustes/idioma' },
        { icon: 'ver', title: t('accessibility.title'), href: '/ajustes/accesibilidad' },
      ],
    },
    {
      title: t('settings.help'),
      entries: [
        { icon: 'chat', title: t('support.title'), href: '/ayuda' },
        { icon: 'documento', title: t('legal.title'), href: '/legal' },
      ],
    },
  ];
}
