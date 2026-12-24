import {
  JOB_CATEGORIES,
  JOB_SCHEDULES,
  type JobCategory,
  type JobSchedule,
} from '@lumen/contracts';
import { Button, Chip, EmptyState, IconButton, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useDebounced } from '@/shell/useDebounced';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { dayFromToday, useDayLabel } from '@/shell/calendarDay';
import { trabajoApi } from './api';
import { JobFilters, type MoreFilters } from './JobFilters';
import { JobRows } from './JobRow';
import { restoreRecentSearches, useRecentSearches } from './recentSearches';

const QUERY_MIN = 2;
const RECOMMENDED_SHOWN = 3;

/** Días que se ofrecen para buscar turnos sueltos. */
const SHIFT_DAYS = Array.from({ length: 7 }, (_, i) => i);

/**
 * Portada de Trabajo (m-tra-inicio; TRA-05, TRA-07, TRA-13): búsqueda con filtros, las ofertas
 * recomendadas mientras no se busca nada y guardar la búsqueda como alerta.
 */
export default function TrabajoPillar() {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [category, setCategory] = useState<JobCategory | null>(null);
  const [schedule, setSchedule] = useState<JobSchedule | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const dayLabel = useDayLabel();
  // El día solo filtra turnos por horas (TRA-24): al quitar esa jornada deja de contar.
  const shiftDate = schedule === 'horas' ? day : null;
  const [more, setMore] = useState<MoreFilters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const moreCount = Object.keys(more).length;
  const [saved, setSaved] = useState(false);
  const term = text.trim();
  const typed = term.length >= QUERY_MIN ? term : '';
  const q = useDebounced(typed);
  const filtering = Boolean(q || category || schedule || moreCount);
  const query = useCallback(
    () => ({
      ...(q ? { q } : {}),
      ...(category ? { category } : {}),
      ...(schedule ? { schedule } : {}),
      ...(shiftDate ? { shiftDate } : {}),
      ...more,
    }),
    [q, category, schedule, shiftDate, more],
  );
  // Al volver de una oferta, las tarjetas traen ya los inscritos y mi candidatura.
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => trabajoApi.jobs(query()), [query]),
  );
  const recommended = useFocusedResource(trabajoApi.recommended);
  const recent = useRecentSearches();
  useEffect(() => void restoreRecentSearches(), []);
  const save = useAction(async () => {
    await trabajoApi.saveAlert(query());
    setSaved(true);
  });
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setSaved(false);
      set(value);
    };
  const picks = recommended.data?.jobs.slice(0, RECOMMENDED_SHOWN) ?? [];
  // Sin recomendadas es que ya está inscrito en todo lo abierto (lo propio no se recomienda): se
  // dice, en vez de dejar el bloque vacío.
  const allApplied = Boolean(recommended.data) && !picks.length && Boolean(data?.jobs.length);
  // Las ofertas solo se sirven con la edad verificada (NUC-06): sin ella, se dice y se lleva allí.
  if (missing && !data) {
    return (
      <View testID="lumen-pillar-module:trabajo" style={{ flex: 1 }}>
        <Screen header={<ScreenHeader title={t('nav.trabajo')} big />}>
          <EmptyState
            icon="verificado"
            title={t('trabajo.verifyFirst')}
            text={t('trabajo.verifyFirstText')}
            action={
              <Button
                label={t('trabajo.verify')}
                onPress={() =>
                  router.push({ pathname: '/verificacion', params: { volver: '/trabajo' } })
                }
              />
            }
          />
        </Screen>
      </View>
    );
  }
  return (
    <View testID="lumen-pillar-module:trabajo" style={{ flex: 1 }}>
      <Screen
        onRefresh={async () => {
          await Promise.all([reload(), recommended.reload()]);
        }}
        failed={failed && !data}
        header={
          <ScreenHeader
            title={t('nav.trabajo')}
            big
            actions={
              <>
                {/* Con texto: el maletín ya es el icono del pilar y de la pestaña Ofertas. */}
                <Button
                  label={t('trabajo.hiring')}
                  variant="ghost"
                  small
                  onPress={() => router.push('/trabajo/empresas')}
                />
                <IconButton
                  icon="notificacion"
                  label={t('trabajo.alerts')}
                  onPress={() => router.push('/trabajo/alertas')}
                />
              </>
            }
          />
        }
      >
        <TextField
          label={t('trabajo.search')}
          search
          value={text}
          onChangeText={change(setText)}
          autoCorrect={false}
          maxLength={40}
          returnKeyType="search"
          onSubmitEditing={() => recent.remember(typed)}
        />
        {!term && recent.terms.length ? (
          <ListSection
            title={t('trabajo.recentSearches')}
            action={
              <Button
                label={t('trabajo.clearSearches')}
                variant="ghost"
                small
                onPress={recent.clear}
              />
            }
          >
            <HorizontalRow>
              {recent.terms.map((item) => (
                <Chip
                  key={item}
                  label={item}
                  accessibilityLabel={t('trabajo.searchAgain', { term: item })}
                  onPress={() => change(setText)(item)}
                />
              ))}
            </HorizontalRow>
          </ListSection>
        ) : null}
        <HorizontalRow>
          <Chip
            label={t('trabajo.allCategories')}
            selected={!category}
            onPress={() => change(setCategory)(null)}
          />
          {JOB_CATEGORIES.map((item) => (
            <Chip
              key={item}
              label={t(`trabajo.category.${item}`)}
              selected={category === item}
              onPress={() => change(setCategory)(item)}
            />
          ))}
        </HorizontalRow>
        <HorizontalRow>
          <Chip
            label={moreCount ? t('trabajo.filtersOn', { count: moreCount }) : t('trabajo.filters')}
            icon="ajustes"
            selected={moreCount > 0}
            onPress={() => setFiltersOpen(true)}
          />
          {JOB_SCHEDULES.map((item) => (
            <Chip
              key={item}
              label={t(`trabajo.schedule.${item}`)}
              selected={schedule === item}
              onPress={() => change(setSchedule)(schedule === item ? null : item)}
            />
          ))}
        </HorizontalRow>
        {schedule === 'horas' ? (
          <HorizontalRow>
            {SHIFT_DAYS.map((offset) => {
              const item = dayFromToday(offset);
              return (
                <Chip
                  key={item}
                  label={dayLabel(item)}
                  accessibilityLabel={t('trabajo.shiftsOn', { day: dayLabel(item) })}
                  selected={day === item}
                  onPress={() => change(setDay)(day === item ? null : item)}
                />
              );
            })}
          </HorizontalRow>
        ) : null}
        {!filtering && picks.length ? (
          <ListSection title={t('trabajo.recommended')}>
            <JobRows jobs={picks} />
          </ListSection>
        ) : null}
        {!filtering && allApplied ? (
          <ListSection title={t('trabajo.recommended')}>
            <Text tone="inkMuted">{t('trabajo.allApplied')}</Text>
          </ListSection>
        ) : null}
        {data?.jobs.length ? (
          <ListSection
            title={t(filtering ? 'trabajo.results' : 'trabajo.latest', { count: data.jobs.length })}
            action={
              filtering ? (
                <Button
                  label={t(saved ? 'trabajo.alertSaved' : 'trabajo.saveAlert')}
                  variant="ghost"
                  small
                  loading={save.busy}
                  onPress={saved ? undefined : () => void save.run()}
                />
              ) : undefined
            }
          >
            <JobRows jobs={data.jobs} />
          </ListSection>
        ) : null}
        {save.error ? (
          <Text tone="danger" accessibilityLiveRegion="polite">
            {save.error}
          </Text>
        ) : null}
        {data && !data.jobs.length ? (
          <EmptyState
            icon="buscar"
            title={t('trabajo.noResults')}
            text={t('trabajo.noResultsText')}
            action={
              filtering ? (
                <Button
                  label={t(saved ? 'trabajo.alertSaved' : 'trabajo.notifyMe')}
                  variant="secondary"
                  loading={save.busy}
                  onPress={saved ? undefined : () => void save.run()}
                />
              ) : undefined
            }
          />
        ) : null}
        {filtersOpen ? (
          <JobFilters
            value={more}
            onApply={(filters) => {
              change(setMore)(filters);
              setFiltersOpen(false);
            }}
            onClose={() => setFiltersOpen(false)}
          />
        ) : null}
      </Screen>
    </View>
  );
}
