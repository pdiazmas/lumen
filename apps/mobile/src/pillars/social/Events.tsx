import { Badge, Button, EmptyState, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { eventsApi } from './eventsApi';
import { useEventTexts } from './eventTexts';

/** Mis eventos por venir (SOC-22): los que organizo y a los que me invitan. */
export default function Events() {
  const { t } = useTranslation();
  const texts = useEventTexts();
  const { data, failed, reload } = useFocusedResource(eventsApi.list);
  const events = data?.events ?? [];
  const create = (
    <Button
      label={t('social.events.create')}
      icon="anadir"
      onPress={() => router.push('/social/eventos/nuevo')}
    />
  );
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('social.events.title')} leading={<BackButton />} />}
    >
      {data && !events.length ? (
        <EmptyState
          icon="calendario"
          title={t('social.events.empty')}
          text={t('social.events.emptyText')}
          action={create}
        />
      ) : null}
      <View>
        {events.map((event, i) => (
          <ListItem
            key={event.id}
            icon="calendario"
            title={event.title}
            subtitle={`${texts.when(event)} · ${event.place}`}
            trailing={
              <Badge
                label={texts.status(event)}
                tone={!event.hosting && !event.answer && !event.cancelled ? 'success' : 'neutral'}
              />
            }
            last={i === events.length - 1}
            onPress={() =>
              router.push({ pathname: '/social/eventos/[id]', params: { id: event.id } })
            }
          />
        ))}
      </View>
      {events.length ? create : null}
    </Screen>
  );
}
