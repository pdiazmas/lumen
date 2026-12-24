import type { PublicProfile } from '@lumen/contracts';
import { Avatar, EmptyState, ListItem, TextField } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AccountGate } from './AccountGate';
import { bancoApi } from './api';
import { personName } from './useMovementText';

const TITLES = {
  enviar: 'banco.sendTitle',
  pedir: 'banco.requestTitle',
  programar: 'banco.scheduled.add',
} as const;

/** El servidor busca por @usuario a partir de dos letras (NUC-19). */
const QUERY_MIN = 2;

function People({ title, people, mode }: { title: string; people: PublicProfile[]; mode: string }) {
  const { t } = useTranslation();
  return (
    <ListSection title={title}>
      <View>
        {people.map((p, i) => (
          <ListItem
            key={p.accountId}
            leading={<Avatar name={personName(p)} verified={p.verified} />}
            title={personName(p)}
            subtitle={[
              p.displayName ? `@${p.username}` : null,
              t(p.verified ? 'banco.verifiedPerson' : 'banco.unverifiedPerson'),
            ]
              .filter(Boolean)
              .join(' · ')}
            chevron
            last={i === people.length - 1}
            onPress={() =>
              mode === 'programar'
                ? router.push({ pathname: '/banco/programar', params: { para: p.accountId } })
                : router.push({
                    pathname: '/banco/importe',
                    params: { para: p.accountId, modo: mode },
                  })
            }
          />
        ))}
      </View>
    </ListSection>
  );
}

/**
 * A quién enviar o pedir dinero (m-ban-enviar, BAN-09): gente reciente y búsqueda por @usuario entre
 * quienes tienen cuenta en Banco. `modo=pedir` usa la misma pantalla para pedir y `modo=programar`, para programar un pago.
 */
export default function Payees() {
  const { t } = useTranslation();
  const { modo } = useLocalSearchParams<{ modo?: string }>();
  const mode = modo === 'pedir' || modo === 'programar' ? modo : 'enviar';
  const [query, setQuery] = useState('');
  const term = query.trim().replace(/^@/, '').toLowerCase();
  const search = term.length >= QUERY_MIN ? term : '';
  const { data, failed, missing, reload } = useResource(
    useCallback(() => bancoApi.payees(search), [search]),
  );
  if (missing) return <AccountGate onOpened={() => void reload()} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t(TITLES[mode])} leading={<BackButton />} />}
    >
      <TextField
        label={t('banco.searchPeople')}
        search
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={40}
      />
      {mode === 'enviar' ? (
        <ListItem
          icon="banco"
          title={t('banco.transferTitle')}
          subtitle={t('banco.transferText')}
          chevron
          last
          onPress={() => router.push('/banco/transferir')}
        />
      ) : null}
      {data?.results.length ? (
        <People title={t('banco.results')} people={data.results} mode={mode} />
      ) : null}
      {data && search && !data.results.length ? (
        <EmptyState icon="buscar" title={t('banco.noResults')} />
      ) : null}
      {data?.recent.length ? (
        <People title={t('banco.recent')} people={data.recent} mode={mode} />
      ) : null}
      {data && !search && !data.recent.length ? (
        <EmptyState icon="perfil" title={t('banco.searchHint')} />
      ) : null}
    </Screen>
  );
}
