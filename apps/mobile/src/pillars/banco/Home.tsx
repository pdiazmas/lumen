import type { BankAccount } from '@lumen/contracts';
import {
  BalanceCard,
  Button,
  EmptyState,
  IconButton,
  SecurityAlert,
  Text,
  space,
  type IconName,
} from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { bancoApi } from './api';
import { maskIban } from './money';
import { MovementRow } from './MovementRow';

const LATEST = 5;

const ACTIONS: { icon: IconName; label: string; href: Href }[] = [
  { icon: 'enviar', label: 'banco.send', href: '/banco/enviar' },
  {
    icon: 'descargar',
    label: 'banco.request',
    href: { pathname: '/banco/enviar', params: { modo: 'pedir' } },
  },
  { icon: 'anadir', label: 'banco.topup', href: '/banco/recargar' },
];

/** Portada de Banco (m-ban-inicio, BAN-02): saldo, acciones, peticiones pendientes y movimientos. */
export function Home({ account }: { account: BankAccount }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const load = useCallback(async () => {
    const [page, { requests }] = await Promise.all([
      bancoApi.movements('todo', null),
      bancoApi.requests(),
    ]);
    return {
      movements: page.movements.slice(0, LATEST),
      pending: requests.filter((r) => !r.mine && r.status === 'pendiente').length,
    };
  }, []);
  const { data } = useFocusedResource(load);
  const delta = account.weekDeltaCents;
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('banco.title')}
          big
          actions={
            <IconButton
              icon="notificacion"
              label={t('banco.requests')}
              dot={!!data?.pending}
              onPress={() => router.push('/banco/peticiones')}
            />
          }
        />
      }
    >
      <BalanceCard
        label={t('banco.balance')}
        amount={euros(account.balanceCents)}
        delta={
          delta
            ? t('banco.thisWeek', { amount: `${delta > 0 ? '+' : '−'}${euros(Math.abs(delta))}` })
            : undefined
        }
        iban={maskIban(account.iban)}
        hideLabel={t('banco.hide')}
        showLabel={t('banco.show')}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
        {ACTIONS.map((action) => (
          <View key={action.label} style={{ alignItems: 'center', gap: space[1] }}>
            <IconButton
              icon={action.icon}
              label={t(action.label)}
              filled
              onPress={() => router.push(action.href)}
            />
            <Text variant="caption" tone="inkMuted" accessibilityElementsHidden>
              {t(action.label)}
            </Text>
          </View>
        ))}
      </View>
      {data?.pending ? (
        <SecurityAlert
          tone="info"
          icon="notificacion"
          title={t('banco.pendingRequests', { count: data.pending })}
          text={t('banco.requestsToPay')}
          actions={
            <Button
              label={t('banco.requests')}
              small
              variant="secondary"
              onPress={() => router.push('/banco/peticiones')}
            />
          }
        />
      ) : null}
      {data && !data.movements.length ? (
        <EmptyState
          icon="tarjeta"
          title={t('banco.noMovements')}
          text={t('banco.noMovementsText')}
          action={
            <Button label={t('banco.topup')} small onPress={() => router.push('/banco/recargar')} />
          }
        />
      ) : null}
      {data?.movements.length ? (
        <ListSection title={t('banco.movements')}>
          <View>
            {data.movements.map((m, i) => (
              <MovementRow key={m.id} movement={m} last={i === data.movements.length - 1} />
            ))}
          </View>
          <Button
            label={t('banco.seeAll')}
            variant="ghost"
            onPress={() => router.push('/banco/movimientos')}
          />
        </ListSection>
      ) : null}
      <SecurityAlert tone="info" title={t('banco.sandboxTitle')} text={t('banco.sandboxText')} />
    </Screen>
  );
}
