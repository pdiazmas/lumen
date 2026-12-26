import type { PublicProfile } from '@lumen/contracts';
import { announce, Button, ListItem, Text, space, StatusText } from '@lumen/ui';
import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';

const nameOf = (p: PublicProfile) => p.displayName ?? p.username;

/** Ocultarse de personas concretas (CIT-36): no os veréis en Descubrir. */
export default function HiddenPeople() {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useFocusedResource(citasApi.hidden);
  const change = useAction(async (person: PublicProfile, hide: boolean) => {
    if (hide) await citasApi.hidePerson(person.accountId);
    else await citasApi.showPerson(person.accountId);
    await reload();
    announce(t(hide ? 'citas.nowHidden' : 'citas.nowShown', { name: nameOf(person) }));
  });
  // Sin perfil no hay de quién ocultarse: la portada dice qué hacer.
  if (missing) return <Redirect href="/citas" />;
  const people = data?.people ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('citas.hidePeople')} leading={<BackButton />} />}
    >
      <View style={{ gap: space[6] }}>
        <Text tone="inkMuted">{t('citas.hidePeopleText')}</Text>
        <PeopleSearch
          onChoose={(person) => void change.run(person, true)}
          exclude={people.map((p) => p.accountId)}
        />
        <StatusText message={change.error} />
        {people.length ? (
          <ListSection title={t('citas.hiddenFrom')}>
            {people.map((person, i) => (
              <ListItem
                key={person.accountId}
                title={nameOf(person)}
                subtitle={`@${person.username}`}
                last={i === people.length - 1}
                trailing={
                  <Button
                    label={t('citas.showShort')}
                    accessibilityLabel={t('citas.showPerson', { name: nameOf(person) })}
                    centered
                    disabled={change.busy}
                    variant="secondary"
                    small
                    onPress={() => void change.run(person, false)}
                  />
                }
              />
            ))}
          </ListSection>
        ) : null}
      </View>
    </Screen>
  );
}
