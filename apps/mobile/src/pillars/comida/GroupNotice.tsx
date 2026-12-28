import type { GroupOrder } from '@lumen/contracts';
import { Button, SecurityAlert, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** En el carrito, recuerda que esta parte va a un pedido de grupo y deja verlo o salir de él. */
export function GroupNotice({
  group,
  onLeave,
}: {
  /** `null` si ya no existe o se cerró sin haber pedido en él. */
  group: GroupOrder | null;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const open = group?.open ?? false;
  return (
    <SecurityAlert
      tone={open ? 'info' : 'warning'}
      icon="perfil"
      title={t(open ? 'comida.group.inCart' : 'comida.group.closed')}
      text={t(
        !open
          ? 'comida.group.closedText'
          : group?.mode === 'recoger'
            ? 'comida.group.inCartPickup'
            : 'comida.group.inCartText',
      )}
      actions={
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          {group ? (
            <Button
              label={t('comida.group.see')}
              variant="secondary"
              small
              onPress={() =>
                router.push({ pathname: '/comida/grupo/[id]', params: { id: group.id } })
              }
            />
          ) : null}
          <Button label={t('comida.group.leave')} variant="ghost" small onPress={onLeave} />
        </View>
      }
    />
  );
}
