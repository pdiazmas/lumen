import type { JobQuery } from '@lumen/contracts';
import { Button, space } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { trabajoApi } from './api';
import { useWorkDayLabel } from './texts';

/** Lo que se puede quitar de una búsqueda; sin la jornada, el día tampoco cuenta. */
const CRITERIA = [
  'q',
  'shiftDate',
  'province',
  'contract',
  'minSalaryCents',
  'category',
  'schedule',
] as const;
export type Criterion = (typeof CRITERIA)[number];

const without = (query: JobQuery, key: Criterion): JobQuery => ({
  ...query,
  [key]: undefined,
  ...(key === 'schedule' ? { shiftDate: undefined } : {}),
});

/**
 * Una búsqueda sin resultados: qué quitar para que los haya, y cuántos (TRA-05). Con un solo criterio
 * no hay nada que aflojar.
 */
export function Loosen({ query, onDrop }: { query: JobQuery; onDrop: (key: Criterion) => void }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const dayLabel = useWorkDayLabel();
  const { data } = useResource(
    useCallback(async () => {
      const keys = CRITERIA.filter((key) => query[key] !== undefined);
      if (keys.length < 2) return [];
      const found = await Promise.all(
        keys.map(async (key) => ({ key, ...(await trabajoApi.jobs(without(query, key))) })),
      );
      return found
        .filter(({ jobs }) => jobs.length)
        .map(({ key, jobs, next }) => ({ key, count: jobs.length, more: Boolean(next) }));
    }, [query]),
  );
  const named = (key: Criterion) => {
    if (key === 'q') return `«${query.q}»`;
    if (key === 'shiftDate') return dayLabel(query.shiftDate!);
    if (key === 'minSalaryCents')
      return t('trabajo.loosenSalary', { amount: euros(query.minSalaryCents!) });
    return t(`trabajo.${key}.${query[key]}` as 'trabajo.province.lleida');
  };
  if (!data?.length) return null;
  return (
    <View style={{ alignItems: 'center', gap: space[2] }}>
      {data.map(({ key, count, more }) => (
        <Button
          key={key}
          label={t(more ? 'trabajo.loosenMore' : 'trabajo.loosen', { what: named(key), count })}
          variant="secondary"
          onPress={() => onDrop(key)}
        />
      ))}
    </View>
  );
}
