import { Button, EmptyState, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNotedAction } from '@/shell/FailureNote';
import { controlsApi } from './api';
import { openProfile } from './navigation';
import { PersonRow } from './PersonRow';
import { nameOf } from './profileName';
import { useFocusedResource } from '@/api/useFocusedResource';

/** Cuentas restringidas: sus comentarios solo los ven ellas (SOC-24). */
export default function Restricted() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(controlsApi.restricted);
  const accounts = data?.accounts ?? [];
  const lift = useNotedAction(async (accountId: string) => {
    await controlsApi.restrict(accountId, false);
    await reload();
  });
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
          <PersonRow
            key={a.accountId}
            person={a}
            onPress={() => openProfile(a.username)}
            last={i === accounts.length - 1}
            trailing={
              <Button
                label={t('social.unrestrict')}
                variant="secondary"
                small
                accessibilityLabel={`${t('social.unrestrict')}, ${nameOf(a)}`}
                onPress={() => void lift.run(a.accountId)}
              />
            }
          />
        ))}
      </View>
    </Screen>
  );
}
