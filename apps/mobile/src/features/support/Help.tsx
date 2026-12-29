import type { SupportCase } from '@lumen/contracts';
import { Badge, Button, ListItem, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { supportApi } from './api';
import { GUIDES, availableGuides, questionsOf, type GuideTopic } from './guides';

/** Pasadas las 24 horas prometidas, no se siguen prometiendo. */
const late = (since: string) => Date.now() - Date.parse(since) > 24 * 3_600_000;

function caseSubtitle(c: SupportCase, t: TFunction, date: (iso: string) => string) {
  if (c.status === 'resuelto') return t('support.resolvedOn', { date: date(c.updatedAt) });
  const status = t(`support.status.${c.status}`);
  return c.waitingSince
    ? t(late(c.waitingSince) ? 'support.waitingLate' : 'support.waitingTeam', { status })
    : t('support.waitingYou', { status });
}

/** Preguntas de las guías que contienen lo buscado, sin distinguir tildes ni mayúsculas. */
function useSearch(query: string) {
  const { t } = useTranslation();
  const plain = (s: string) =>
    s
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  const needle = plain(query.trim());
  if (needle.length < 2) return null;
  return availableGuides().flatMap((topic) =>
    questionsOf(topic)
      .filter((q) =>
        plain(`${t(`support.faq.${topic}.${q}.q`)} ${t(`support.faq.${topic}.${q}.a`)}`).includes(
          needle,
        ),
      )
      .map((q) => ({ topic, q })),
  );
}

/** Ayuda y soporte (m-trv-soporte, TRV-08): buscar en las guías, tus casos y hablar con el equipo. */
export default function Help() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const results = useSearch(query);
  const { data: cases, failed, reload } = useFocusedResource(supportApi.mine);
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const openGuide = (topic: GuideTopic, q?: string) =>
    router.push({
      pathname: '/ayuda/guia/[tema]',
      params: q ? { tema: topic, q } : { tema: topic },
    });

  return (
    <Screen
      failed={failed && !cases}
      loading={!cases && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('support.title')} leading={<BackButton />} />}
      footer={
        <Button label={t('support.contact')} block onPress={() => router.push('/ayuda/nuevo')} />
      }
    >
      <TextField label={t('support.search')} search value={query} onChangeText={setQuery} />
      {results ? (
        <ListSection title={t('support.results')}>
          {results.length === 0 ? (
            <Text tone="inkMuted">{t('support.noResults', { query: query.trim() })}</Text>
          ) : (
            results.map(({ topic, q }, i) => (
              <ListItem
                key={`${topic}-${q}`}
                icon={GUIDES[topic].icon}
                title={t(`support.faq.${topic}.${q}.q`)}
                chevron
                last={i === results.length - 1}
                onPress={() => openGuide(topic, q)}
              />
            ))
          )}
        </ListSection>
      ) : null}
      {cases && cases.length > 0 ? (
        <ListSection title={t('support.cases')}>
          {cases.map((c, i) => (
            <ListItem
              key={c.id}
              icon="chat"
              title={c.subject}
              subtitle={caseSubtitle(c, t, date)}
              trailing={
                c.status === 'resuelto' ? undefined : (
                  <Badge label={t('support.status.abierto')} tone="neutral" />
                )
              }
              chevron
              last={i === cases.length - 1}
              onPress={() => router.push({ pathname: '/ayuda/caso/[id]', params: { id: c.id } })}
            />
          ))}
        </ListSection>
      ) : null}
      <ListSection title={t('support.guides')}>
        {availableGuides().map((topic, i, all) => (
          <ListItem
            key={topic}
            icon={GUIDES[topic].icon}
            title={t(`support.guide.${topic}`)}
            chevron
            last={i === all.length - 1}
            onPress={() => openGuide(topic)}
          />
        ))}
      </ListSection>
    </Screen>
  );
}
