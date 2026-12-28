import type { BankAccount } from '@lumen/contracts';
import {
  BalanceCard,
  Button,
  EmptyState,
  IconButton,
  ListItem,
  SecurityAlert,
  Text,
  space,
  type IconName,
} from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { usePreferences } from '@/state/preferences';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { bancoApi } from './api';
import { IbanSheet } from './IbanSheet';
import { maskIban } from './money';
import { MovementRow } from './MovementRow';
import { SecurityNotice } from './SecurityNotice';
import { personName } from './useMovementText';

const LATEST = 5;

/** Al acabar se vuelve a esta portada tal como estaba: si se abrió desde una compra, con su flecha. */
const TOPUP = { pathname: '/banco/recargar', params: { volver: 'banco' } } as const;
const ACTIONS: { icon: IconName; label: string; href: Href }[] = [
  { icon: 'enviar', label: 'banco.send', href: '/banco/enviar' },
  {
    icon: 'descargar',
    label: 'banco.request',
    href: { pathname: '/banco/enviar', params: { modo: 'pedir' } },
  },
  { icon: 'anadir', label: 'banco.topup', href: TOPUP },
];

/** Lo único que se puede hacer con la cuenta limitada o sin verificar (EST3-03). */
const CASH_OUT: (typeof ACTIONS)[number] = {
  icon: 'enviar',
  label: 'banco.cashOut.title',
  href: '/banco/sacar',
};

/** Portada de Banco (m-ban-inicio, BAN-02): saldo, acciones, peticiones pendientes y movimientos. */
export function Home({
  account,
  limited,
}: {
  account: BankAccount;
  limited: 'restricted' | 'unverified' | null;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const hideBalance = usePreferences((s) => s.hideBalance);
  const setHideBalance = usePreferences((s) => s.setHideBalance);
  const load = useCallback(async () => {
    const [page, { requests }] = await Promise.all([
      bancoApi.movements('todo', null),
      bancoApi.requests(),
    ]);
    return {
      movements: page.movements.slice(0, LATEST),
      pending: requests.filter((r) => !r.mine && r.status === 'pendiente'),
    };
  }, []);
  const { data, failed, reload } = useFocusedResource(load);
  const [showingIban, setShowingIban] = useState(false);
  const pending = data?.pending ?? [];
  const delta = account.weekDeltaCents;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      header={
        <ScreenHeader
          title={t('banco.title')}
          big
          actions={
            <IconButton
              icon="descargar"
              label={
                pending.length
                  ? `${t('banco.requests')}. ${t('banco.pendingRequests', { count: pending.length })}`
                  : t('banco.requests')
              }
              dot={!!pending.length}
              onPress={() => router.push('/banco/peticiones')}
            />
          }
        />
      }
    >
      <SecurityNotice />
      <BalanceCard
        label={t('banco.balance')}
        amount={euros(account.balanceCents)}
        deltaTone={delta < 0 ? 'inkMuted' : 'success'}
        delta={
          delta
            ? t('banco.thisWeek', { amount: `${delta > 0 ? '+' : '−'}${euros(Math.abs(delta))}` })
            : undefined
        }
        iban={maskIban(account.iban)}
        ibanLabel={t('banco.ibanEnding', { last: account.iban.slice(-4) })}
        onIbanPress={() => setShowingIban(true)}
        hidden={hideBalance}
        onHiddenChange={setHideBalance}
        hiddenLabel={t('banco.balanceHidden')}
        hideLabel={t('banco.hide')}
        showLabel={t('banco.show')}
      />
      {showingIban ? <IbanSheet iban={account.iban} onClose={() => setShowingIban(false)} /> : null}
      {limited ? (
        <SecurityAlert
          tone="warning"
          icon="candado"
          title={t(`banco.cashOut.${limited}`)}
          text={t(`banco.cashOut.${limited}Text`)}
          actions={
            limited === 'unverified' ? (
              <Button
                label={t('banco.verifyFirst')}
                small
                variant="secondary"
                onPress={() =>
                  router.push({ pathname: '/verificacion', params: { volver: '/banco' } })
                }
              />
            ) : undefined
          }
        />
      ) : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
        {(limited ? [CASH_OUT] : ACTIONS).map((action) => (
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
      {pending[0] ? (
        <SecurityAlert
          tone="info"
          icon="descargar"
          title={
            pending.length === 1
              ? t('banco.asksYou', {
                  name: personName(pending[0].person),
                  amount: euros(pending[0].amountCents),
                })
              : t('banco.pendingRequests', { count: pending.length })
          }
          text={(pending.length === 1 && pending[0].concept) || t('banco.requestsText')}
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
            limited ? undefined : (
              <Button label={t('banco.topup')} small onPress={() => router.push(TOPUP)} />
            )
          }
        />
      ) : null}
      {data?.movements.length ? (
        <ListSection
          title={t('banco.movements')}
          action={
            <Button
              label={t('banco.seeAll')}
              variant="ghost"
              small
              onPress={() => router.push('/banco/movimientos')}
            />
          }
        >
          <View>
            {data.movements.map((m, i) => (
              <MovementRow key={m.id} movement={m} last={i === data.movements.length - 1} />
            ))}
          </View>
        </ListSection>
      ) : null}
      {/* Lo de cada día va arriba (saldo, acciones, movimientos); el resto de servicios, debajo. */}
      <ListSection title={t('banco.more')}>
        <View>
          <ListItem
            icon="encuesta"
            title={t('banco.insights')}
            chevron
            onPress={() => router.push('/banco/resumen')}
          />
          <ListItem
            icon="compartir"
            title={t('banco.splits')}
            chevron
            onPress={() => router.push('/banco/divididos')}
          />
          <ListItem
            icon="reloj"
            title={t('banco.scheduled.title')}
            chevron
            onPress={() => router.push('/banco/programados')}
          />
          <ListItem
            icon="tarjeta"
            title={t('banco.subs.title')}
            chevron
            onPress={() => router.push('/banco/suscripciones')}
          />
          <ListItem
            icon="estrella"
            title={t('banco.cashback.title')}
            chevron
            onPress={() => router.push('/banco/cashback')}
          />
          <ListItem
            icon="escudo-alerta"
            title={t('banco.dispute.title')}
            chevron
            onPress={() => router.push('/banco/reclamaciones')}
          />
          <ListItem
            icon="recibo"
            title={t('banco.debits.title')}
            chevron
            onPress={() => router.push('/banco/recibos')}
          />
          <ListItem
            icon="telefono"
            title={t('banco.security.callCheck')}
            chevron
            onPress={() => router.push('/banco/llamada')}
          />
          <ListItem
            icon="verificado"
            title={t('banco.fees.title')}
            chevron
            last
            onPress={() => router.push('/banco/comisiones')}
          />
        </View>
      </ListSection>
      <SecurityAlert tone="info" title={t('banco.sandboxTitle')} text={t('banco.sandboxText')} />
    </Screen>
  );
}
