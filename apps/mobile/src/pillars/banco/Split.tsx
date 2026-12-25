import {
  CONCEPT_MAX,
  SPLIT_PEOPLE_MAX,
  type PublicProfile,
  type SplitCreate,
  type Split as SplitView,
} from '@lumen/contracts';
import { Button, Checkbox, EmptyState, TextField, StatusText, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { SectionTitle } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { Done } from './Done';
import { parseAmount } from './money';
import { useMoneyAction } from './useMoneyAction';
import { personName } from './useMovementText';

const QUERY_MIN = 2;

/**
 * Dividir un gasto (m-ban-dividir, BAN-12): total, concepto y con quién. A cada persona le llega una
 * petición por su parte; no se cobra nada hasta que ella la paga.
 */
export default function Split() {
  const { t } = useTranslation();
  const euros = useEuros();
  const params = useLocalSearchParams<{ importe?: string; concepto?: string; con?: string }>();
  const [amount, setAmount] = useState(params.importe ?? '');
  const [concept, setConcept] = useState(params.concepto ?? '');
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<PublicProfile[]>([]);
  const [done, setDone] = useState<SplitView | null>(null);
  const term = query.trim().replace(/^@/, '').toLowerCase();
  const search = term.length >= QUERY_MIN ? term : '';
  const { data } = useResource(useCallback(() => bancoApi.payees(search), [search]));
  // Desde un chat llega ya con la persona puesta (CIT-27).
  const { con } = params;
  useEffect(() => {
    if (!con) return;
    void bancoApi
      .payee(con)
      .then(({ person }) => setChosen([person]))
      .catch(() => undefined);
  }, [con]);
  const cents = parseAmount(amount);
  const shareCents = cents && chosen.length ? Math.floor(cents / (chosen.length + 1)) : 0;
  const create = useMoneyAction(
    'division',
    async (split: SplitCreate, idempotencyKey) =>
      setDone(await bancoApi.split({ ...split, idempotencyKey })),
    { RATE_LIMITED: 'banco.tooManyRequests', NOT_FOUND: 'banco.payeeGone' },
  );
  const send = () =>
    void create.run({
      totalCents: cents!,
      concept: concept.trim(),
      people: chosen.map((person) => person.accountId),
    });
  if (done) {
    return (
      <Done
        title={t('banco.splitDone')}
        headline={t('banco.splitHeadline', {
          amount: euros(done.shareCents),
          count: done.shares.length,
        })}
        text={t('banco.splitText')}
      />
    );
  }
  // Las elegidas siguen a la vista aunque la búsqueda cambie.
  const found = [...(data?.results ?? []), ...(data?.recent ?? [])];
  const people = [
    ...chosen,
    ...found.filter(
      (person, i) =>
        !chosen.some((c) => c.accountId === person.accountId) &&
        found.findIndex((f) => f.accountId === person.accountId) === i,
    ),
  ];
  const toggle = (person: PublicProfile, on: boolean) =>
    setChosen(on ? [...chosen, person] : chosen.filter((c) => c.accountId !== person.accountId));
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('banco.splitTitle')}
          leading={<BackButton />}
          actions={
            <Button
              label={t('banco.splits')}
              variant="ghost"
              small
              onPress={() => router.push('/banco/divididos')}
            />
          }
        />
      }
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={create.error} />
          <Button
            label={
              shareCents
                ? t('banco.splitAsk', { amount: euros(shareCents) })
                : t('banco.splitAction')
            }
            block
            loading={create.busy}
            onPress={shareCents && concept.trim() ? send : undefined}
          />
        </View>
      }
    >
      <AmountField help={t('banco.splitHelp')} value={amount} onChangeText={setAmount} />
      <TextField
        label={t('banco.concept')}
        value={concept}
        onChangeText={setConcept}
        maxLength={CONCEPT_MAX}
      />
      <SectionTitle>{t('banco.splitWith')}</SectionTitle>
      <TextField
        label={t('banco.searchPeople')}
        search
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={40}
      />
      <View>
        {people.map((person) => {
          const on = chosen.some((c) => c.accountId === person.accountId);
          return (
            <Checkbox
              key={person.accountId}
              label={personName(person)}
              value={on}
              onChange={(value) =>
                value && chosen.length >= SPLIT_PEOPLE_MAX ? undefined : toggle(person, value)
              }
            />
          );
        })}
      </View>
      {data && !people.length ? <EmptyState icon="perfil" title={t('banco.searchHint')} /> : null}
    </Screen>
  );
}
