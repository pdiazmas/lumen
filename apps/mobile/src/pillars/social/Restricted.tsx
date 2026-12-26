import { Button, EmptyState, ListItem, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { PersonAvatar } from './PersonAvatar';
import { controlsApi } from './api';
import { nameOf } from './profileName';
import { useFocusedResource } from '@/api/useFocusedResource';

/** Cuentas restringidas: sus comentarios solo los ven ellas (SOC-24). */
export default function Restricted() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(controlsApi.restricted);
  const accounts = data?.accounts ?? [];
  const lift = (accountId: string) =>
    void controlsApi
      .restrict(accountId, false)
      .then(reload)
      .catch(() => undefined);
  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('social.restricted')} leading={<BackButton />} />}
    >
      <Text tone="inkMuted">{t('social.restrictedHelp')}</Text>
      {data && !accounts.length ? (
        <EmptyState icon="candado" title={t('social.noRestricted')} />
      ) : null}
      <View>
        {accounts.map((a, i) => (
          <ListItem
            key={a.accountId}
            leading={<PersonAvatar person={a} />}
            title={nameOf(a)}
            subtitle={`@${a.username}`}
            last={i === accounts.length - 1}
            trailing={
              <Button
                label={t('social.unrestrict')}
                variant="secondary"
                small
                onPress={() => lift(a.accountId)}
              />
            }
          />
        ))}
      </View>
    </Screen>
  );
}
