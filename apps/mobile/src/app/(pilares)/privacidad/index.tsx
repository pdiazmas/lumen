import { ListItem, type IconName } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

interface Entry {
  icon: IconName;
  title: string;
  subtitle?: string;
  href: Href;
}

const SECTIONS: { title: string; entries: Entry[] }[] = [
  {
    title: 'privacy.yourData',
    entries: [
      {
        icon: 'descargar',
        title: 'privacy.download',
        subtitle: 'privacy.downloadSub',
        href: '/privacidad/descargar',
      },
      {
        icon: 'candado',
        title: 'privacy.permissions',
        subtitle: 'privacy.permissionsSub',
        href: '/privacidad/permisos',
      },
      {
        icon: 'confirmar',
        title: 'privacy.consents',
        subtitle: 'privacy.consentsSub',
        href: '/privacidad/consentimientos',
      },
    ],
  },
  {
    title: 'safety.people',
    entries: [{ icon: 'cerrar', title: 'safety.blocked', href: '/privacidad/bloqueados' }],
  },
  {
    title: 'privacy.danger',
    entries: [
      {
        icon: 'alerta',
        title: 'privacy.delete',
        subtitle: 'privacy.deleteSub',
        href: '/privacidad/borrar',
      },
    ],
  },
];

/** Centro de privacidad (m-nuc-centro-privacidad, NUC-17, NUC-19). */
export default function CentroPrivacidad() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader title={t('privacy.centerTitle')} leading={<BackButton />} />}>
      {SECTIONS.map((section) => (
        <ListSection key={section.title} title={t(section.title)}>
          {section.entries.map((e, i) => (
            <ListItem
              key={e.title}
              icon={e.icon}
              title={t(e.title)}
              subtitle={e.subtitle ? t(e.subtitle) : undefined}
              chevron
              last={i === section.entries.length - 1}
              onPress={() => router.push(e.href)}
            />
          ))}
        </ListSection>
      ))}
    </Screen>
  );
}
