import type { PublicProfile } from '@lumen/contracts';
import { Avatar, EmptyState, ListItem, TextField } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AccountGate } from './AccountGate';
import { personName } from './useMovementText';
import { usePayeeSearch } from './usePayeeSearch';

const TITLES = {
  enviar: 'banco.sendTitle',
  pedir: 'banco.requestTitle',
  programar: 'banco.scheduled.add',
} as const;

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
  const { query, setQuery, results, recent, nobody, empty, failed, missing, reload } =
    usePayeeSearch();
  if (missing) return <AccountGate onOpened={() => void reload()} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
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
      {results.length ? <People title={t('banco.results')} people={results} mode={mode} /> : null}
      {nobody ? <EmptyState icon="buscar" title={t('banco.noResults')} /> : null}
      {recent.length ? <People title={t('banco.recent')} people={recent} mode={mode} /> : null}
      {empty ? <EmptyState icon="perfil" title={t('banco.searchHint')} /> : null}
    </Screen>
  );
}
