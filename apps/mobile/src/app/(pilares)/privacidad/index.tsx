import { ListItem, type IconName } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

interface Entry {
  icon: IconName;
  key: 'download' | 'permissions' | 'consents' | 'delete';
  href: Href;
}

const DATA: Entry[] = [
  { icon: 'anadir', key: 'download', href: '/privacidad/descargar' },
  { icon: 'candado', key: 'permissions', href: '/privacidad/permisos' },
  { icon: 'confirmar', key: 'consents', href: '/privacidad/consentimientos' },
];
const DANGER: Entry[] = [{ icon: 'alerta', key: 'delete', href: '/privacidad/borrar' }];

/** Centro de privacidad (m-nuc-centro-privacidad, NUC-17). */
export default function CentroPrivacidad() {
  const { t } = useTranslation();
  const rows = (entries: Entry[]) =>
    entries.map((e, i) => (
      <ListItem
        key={e.key}
        icon={e.icon}
        title={t(`privacy.${e.key}`)}
        subtitle={t(`privacy.${e.key}Sub`)}
        chevron
        last={i === entries.length - 1}
        onPress={() => router.push(e.href)}
      />
    ));
  return (
    <Screen header={<ScreenHeader title={t('privacy.centerTitle')} leading={<BackButton />} />}>
      <ListSection title={t('privacy.yourData')}>{rows(DATA)}</ListSection>
      <ListSection title={t('privacy.danger')}>{rows(DANGER)}</ListSection>
    </Screen>
  );
}
