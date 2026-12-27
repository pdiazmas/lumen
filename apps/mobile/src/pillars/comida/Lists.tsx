import { EmptyState, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { NewList } from './NewList';

/** Mis listas de restaurantes (COM-07): crear una y entrar en cada una. */
export default function Lists() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(comidaApi.lists);
  const lists = data?.lists ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('comida.lists.title')} leading={<BackButton />} />}
    >
      {lists.length ? (
        <ListSection title={t('comida.lists.yours')}>
          {lists.map((list, i) => (
            <ListItem
              key={list.id}
              title={list.name}
              subtitle={`${t('comida.lists.places', { count: list.restaurantIds.length })}${
                list.shared ? ` · ${t('comida.lists.sharedBadge')}` : ''
              }`}
              chevron
              last={i === lists.length - 1}
              onPress={() =>
                router.push({ pathname: '/comida/lista/[id]', params: { id: list.id } })
              }
            />
          ))}
        </ListSection>
      ) : null}
      {data && !lists.length ? (
        <EmptyState
          icon="guardar"
          title={t('comida.lists.empty')}
          text={t('comida.lists.emptyText')}
        />
      ) : null}
      <ListSection title={t('comida.lists.new')}>
        <NewList onCreated={reload} />
      </ListSection>
    </Screen>
  );
}
