import type { RestrictedList } from '@lumen/contracts';
import { Button, EmptyState, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { useNotedAction } from '@/shell/FailureNote';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { openProfile } from './navigation';
import { PersonRow } from './PersonRow';
import { nameOf } from './profileName';

/** Cada fila lleva su propia petición: quitar dos seguidas no pierde la segunda. */
function LiftButton({ name, onLift }: { name: string; onLift: () => Promise<void> }) {
  const { t } = useTranslation();
  const lift = useNotedAction(onLift);
  return (
    <Button
      label={t('social.unrestrict')}
      variant="secondary"
      small
      loading={lift.busy}
      accessibilityLabel={`${t('social.unrestrict')}, ${name}`}
      onPress={() => void lift.run()}
    />
  );
}

/** Lista privada de cuentas de la que se puede quitar a cada una (restringidas, silenciadas). */
export function AccountsScreen({
  title,
  help,
  empty,
  icon,
  load,
  lift,
}: {
  title: string;
  help: string;
  empty: string;
  icon: 'candado' | 'silencio';
  load: () => Promise<RestrictedList>;
  lift: (accountId: string) => Promise<unknown>;
}) {
  const { data, failed, reload } = useFocusedResource(load);
  const accounts = data?.accounts ?? [];
  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={title} leading={<BackButton />} />}
    >
      <Text tone="inkMuted">{help}</Text>
      {data && !accounts.length ? <EmptyState icon={icon} title={empty} /> : null}
      <View>
        {accounts.map((a, i) => (
          <PersonRow
            key={a.accountId}
            person={a}
            onPress={() => openProfile(a.username)}
            last={i === accounts.length - 1}
            trailing={
              <LiftButton
                name={nameOf(a)}
                onLift={async () => {
                  await lift(a.accountId);
                  await reload();
                }}
              />
            }
          />
        ))}
      </View>
    </Screen>
  );
}
