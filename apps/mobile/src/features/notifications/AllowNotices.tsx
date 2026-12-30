import { Button, SecurityAlert, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { canBeTold } from '@/shell/awayNotices';
import { usePreferences } from '@/state/preferences';
import { useNotificationPermission } from './useNotificationPermission';

/**
 * Sin permiso, el móvil no avisa de ningún mensaje y nada lo decía fuera de Ajustes (NUC-16): se
 * ofrece donde se echa en falta, hasta que se acepta o se descarta.
 */
export function AllowNotices() {
  const { t } = useTranslation();
  const { permission, allow } = useNotificationPermission();
  const offer = usePreferences((state) => state.offerNotices);
  if (!canBeTold() || !offer || permission?.granted !== false) return null;
  return (
    <SecurityAlert
      tone="info"
      icon="notificacion"
      title={t('safety.away.offer')}
      text={t('safety.away.offerText')}
      actions={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Button label={t('safety.away.allow')} small onPress={() => void allow()} />
          <Button
            label={t('messages.notNow')}
            variant="ghost"
            small
            onPress={() => usePreferences.getState().setOfferNotices(false)}
          />
        </View>
      }
    />
  );
}
