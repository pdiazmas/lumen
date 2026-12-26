import type { ConsentRecord } from '@lumen/contracts';
import { ListItem, type IconName } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform } from 'react-native';
import { privacyApi } from '@/api/privacy';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

type DevicePermission = 'camera' | 'microphone' | 'contacts' | 'location' | 'notifications';

/** Las fotos no están: el selector del sistema entrega solo las elegidas, sin permiso. */
const DEVICE: { key: DevicePermission; icon: IconName }[] = [
  { key: 'camera', icon: 'camara' },
  { key: 'microphone', icon: 'microfono' },
  { key: 'contacts', icon: 'perfil' },
  { key: 'location', icon: 'ubicacion' },
  { key: 'notifications', icon: 'notificacion' },
];

/**
 * Permisos y consentimientos (m-nuc-permisos, NUC-17, NUC-23). Los permisos del sistema solo los
 * puede cambiar el usuario en los ajustes del teléfono; el historial muestra cada respuesta.
 */
export default function Permisos() {
  const { t } = useTranslation();
  const date = useFormatDate();
  const load = useCallback(() => privacyApi.history(), []);
  const { data, failed, reload } = useResource<ConsentRecord[]>(load);
  const history = [...(data ?? [])].reverse();

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('privacy.permissions')} leading={<BackButton />} />}
    >
      {Platform.OS !== 'web' ? (
        <ListSection title={t('privacy.device')}>
          {DEVICE.map(({ key, icon }, i) => (
            <ListItem
              key={key}
              icon={icon}
              title={t(`privacy.${key}`)}
              subtitle={t('privacy.deviceSub')}
              chevron
              last={i === DEVICE.length - 1}
              onPress={() => void Linking.openSettings()}
            />
          ))}
        </ListSection>
      ) : null}
      <ListSection title={t('privacy.history')}>
        {history.map((record, i) => (
          <ListItem
            key={`${record.purpose}-${record.decidedAt}-${i}`}
            icon={record.granted ? 'confirmar' : 'cerrar'}
            title={t(`privacy.purpose.${record.purpose}`)}
            subtitle={`${t(record.granted ? 'privacy.accepted' : 'privacy.rejected', {
              date: date(record.decidedAt),
            })} · ${t('privacy.version', { version: record.version })}`}
            last={i === history.length - 1}
          />
        ))}
      </ListSection>
    </Screen>
  );
}
