import { Button, SecurityAlert } from '@lumen/ui';
import * as Location from 'expo-location';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { askPermission } from '@/shell/permission';

/** Sin permiso de ubicación la distancia máxima no filtra nada: se dice y se puede dar aquí. */
export function LocationNotice() {
  const { t } = useTranslation();
  const load = useCallback(() => Location.getForegroundPermissionsAsync(), []);
  const { data: permission, reload } = useFocusedResource(load);
  const allow = useAction(async () => {
    await askPermission(Location.requestForegroundPermissionsAsync, permission);
    await reload();
  });
  if (!permission || permission.granted) return null;
  return (
    <SecurityAlert
      tone="info"
      title={t('citas.noLocation')}
      text={t('citas.noLocationText')}
      actions={
        <Button
          label={t('citas.allowLocation')}
          variant="secondary"
          small
          loading={allow.busy}
          onPress={() => void allow.run()}
        />
      }
    />
  );
}
