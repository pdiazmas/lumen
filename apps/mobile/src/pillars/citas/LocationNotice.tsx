import { Button, SecurityAlert, StatusText, space } from '@lumen/ui';
import * as Location from 'expo-location';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { privacyApi } from '@/api/privacy';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { askPermission } from '@/shell/permission';

/**
 * Sin permiso de ubicación en este móvil: la distancia no filtra nada, o lo hace desde la última zona
 * que se compartió (`located`). Se dice cuál de las dos, y se puede dar el permiso o borrar la zona.
 */
export function LocationNotice({ located }: { located: boolean }) {
  const { t } = useTranslation();
  const [forgotten, setForgotten] = useState(false);
  const load = useCallback(() => Location.getForegroundPermissionsAsync(), []);
  const { data: permission, reload } = useFocusedResource(load);
  const allow = useAction(async () => {
    await askPermission(Location.requestForegroundPermissionsAsync, permission);
    await reload();
  });
  const forget = useAction(async () => {
    await privacyApi.updateMode('dating', { location: 'nobody' });
    setForgotten(true);
  });
  if (!permission || permission.granted) return null;
  const kept = located && !forgotten;
  return (
    <SecurityAlert
      tone="info"
      title={t(kept ? 'citas.lastLocation' : 'citas.noLocation')}
      text={t(kept ? 'citas.lastLocationText' : 'citas.noLocationText')}
      actions={
        <View style={{ gap: space[2], alignItems: 'flex-start' }}>
          <Button
            label={t('citas.allowLocation')}
            variant="secondary"
            small
            loading={allow.busy}
            onPress={() => void allow.run()}
          />
          {kept ? (
            <Button
              label={t('citas.forgetLocation')}
              variant="ghost"
              small
              loading={forget.busy}
              onPress={() => void forget.run()}
            />
          ) : null}
          <StatusText message={forget.error} />
        </View>
      }
    />
  );
}
