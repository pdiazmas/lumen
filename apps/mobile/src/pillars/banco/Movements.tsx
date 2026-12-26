import { MOVEMENT_FILTERS, type Movement, type MovementFilter } from '@lumen/contracts';
import { Button, Chip, EmptyState, space, StatusText, TextField } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useDebounced } from '@/shell/useDebounced';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { MovementRow } from './MovementRow';
import { HorizontalRow } from '@/shell/HorizontalRow';

/** Agrupa por mes sin cambiar el orden, del más reciente al más antiguo. */
function byMonth(movements: Movement[], monthOf: (iso: string) => string) {
  const groups: { month: string; items: Movement[] }[] = [];
  for (const movement of movements) {
    const month = monthOf(movement.at);
    const last = groups.at(-1);
    if (last?.month === month) last.items.push(movement);
    else groups.push({ month, items: [movement] });
  }
  return groups;
}

/** Todos los movimientos (m-ban-movimientos, BAN-02), por meses y con filtros. */
export default function Movements() {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<MovementFilter>('todo');
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const monthOf = useFormatDate({ month: 'long', year: 'numeric' });
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const page = await bancoApi.movements(filter, cursor, search);
      return { items: page.movements, next: page.next };
    },
    [filter, search],
  );
  const { items, next, loaded, failed, moreFailed, busy, reload, more } =
    usePaged<Movement>(fetchPage);
  return (
    <Screen
      onRefresh={async () => reload()}
      failed={failed}
      loading={!loaded && !failed}
      header={<ScreenHeader title={t('banco.movements')} leading={<BackButton />} />}
    >
      <TextField
        label={t('banco.searchMovements')}
        search
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        maxLength={40}
      />
      <HorizontalRow>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: space[2] }}>
          {MOVEMENT_FILTERS.map((option) => (
            <Chip
              key={option}
              label={t(`banco.filters.${option}`)}
              selected={filter === option}
              onPress={() => setFilter(option)}
            />
          ))}
        </View>
      </HorizontalRow>
      {loaded && !items.length ? (
        <EmptyState
          icon={search ? 'buscar' : 'tarjeta'}
          title={t(search ? 'banco.noMovementsFound' : 'banco.noMovements')}
        />
      ) : null}
      {byMonth(items, monthOf).map(({ month, items: list }) => (
        <ListSection key={month} title={month.charAt(0).toUpperCase() + month.slice(1)}>
          <View>
            {list.map((m, i) => (
              <MovementRow key={m.id} movement={m} last={i === list.length - 1} />
            ))}
          </View>
        </ListSection>
      ))}
      <StatusText message={moreFailed ? t('banco.moreFailed') : null} />
      {next ? (
        <Button label={t('banco.loadMore')} variant="ghost" loading={busy} onPress={more} />
      ) : null}
    </Screen>
  );
}
