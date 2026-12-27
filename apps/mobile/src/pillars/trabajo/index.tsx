import {
  JOB_CATEGORIES,
  JOB_SCHEDULES,
  type JobCard,
  type JobCategory,
  type JobQuery,
  type JobSchedule,
} from '@lumen/contracts';
import { Button, Chip, EmptyState, IconButton, Text, TextField } from '@lumen/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { usePaged } from '@/api/usePaged';
import { useDebounced } from '@/shell/useDebounced';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { VerifyFirst } from '@/shell/VerifyFirst';
import { trabajoApi } from './api';
import { JobFilters, type MoreFilters } from './JobFilters';
import { JobRows } from './JobRow';
import { restoreRecentSearches, useRecentSearches } from './recentSearches';
import { useWorkDayLabel } from './texts';
import { workToday } from './today';

const QUERY_MIN = 2;
const RECOMMENDED_SHOWN = 3;
/** Ofertas de una página del servidor. */
const FIRST_PAGE = 60;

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
  const dayLabel = useWorkDayLabel();
  // El día solo filtra turnos por horas (TRA-24): al quitar esa jornada deja de contar.
  const hourly = schedule === 'horas';
  const shiftDate = hourly ? day : null;
  const [more, setMore] = useState<MoreFilters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const moreCount = Object.keys(more).length;
  const [saved, setSaved] = useState(false);
  const term = text.trim();
  const typed = term.length >= QUERY_MIN ? term : '';
  const q = useDebounced(typed);
  const filtering = Boolean(q || category || schedule || moreCount);
  const query = useCallback(
    (): JobQuery => ({
      ...(q ? { q } : {}),
      ...(category ? { category } : {}),
      ...(schedule ? { schedule } : {}),
      ...(shiftDate ? { shiftDate } : {}),
      ...more,
      // Un mínimo anual no encaja con ningún trabajo por horas: mientras se buscan, no cuenta.
      ...(hourly ? { minSalaryCents: undefined } : {}),
    }),
    [q, category, schedule, shiftDate, more, hourly],
  );
  const list = usePaged<JobCard>(
    useCallback(
      async (cursor) => {
        const { jobs, next } = await trabajoApi.jobs({
          ...query(),
          ...(cursor ? { after: cursor } : {}),
        });
        return { items: jobs, next: next ?? null };
      },
      [query],
    ),
  );
  const { items: jobs, loaded, failed, reload } = list;
  // Al volver de una oferta, las tarjetas traen ya los inscritos y mi candidatura. Con más páginas
  // cargadas no se recarga: se perdería el sitio por el que se iba.
  const refresh = useRef(reload);
  refresh.current = jobs.length > FIRST_PAGE ? () => undefined : reload;
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current) refresh.current();
      opened.current = true;
    }, []),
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
  const allApplied = Boolean(recommended.data) && !picks.length && jobs.length > 0;
  // Con más páginas por cargar, lo que se ve no es el total.
  const total = filtering ? 'results' : 'latest';
  const title = `trabajo.${total}${list.next ? 'More' : ''}` as const;
  if (recommended.missing && !jobs.length) {
    return (
      <View testID="lumen-pillar-module:trabajo" style={{ flex: 1 }}>
        <Screen header={<ScreenHeader title={t('nav.trabajo')} big />}>
          <VerifyFirst text={t('trabajo.verifyFirstText')} back="/trabajo" />
        </Screen>
      </View>
    );
  }
  return (
    <View testID="lumen-pillar-module:trabajo" style={{ flex: 1 }}>
      <Screen
        onRefresh={async () => {
          reload();
          await recommended.reload();
        }}
        stale={list.stale}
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
                  centered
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
        {hourly ? (
          <HorizontalRow>
            {SHIFT_DAYS.map((offset) => {
              const item = workToday(offset);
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
        {failed ? <LoadError onRetry={reload} /> : null}
        {loaded || failed ? null : <Loading />}
        {jobs.length ? (
          <ListSection
            title={t(title, { count: jobs.length })}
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
            <JobRows jobs={jobs} />
            <LoadMore {...list} />
          </ListSection>
        ) : null}
        {save.error ? (
          <Text tone="danger" accessibilityLiveRegion="polite">
            {save.error}
          </Text>
        ) : null}
        {loaded && !jobs.length ? (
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
            hourly={hourly}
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
