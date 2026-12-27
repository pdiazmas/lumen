import type { MoneyRequest, Movement } from '@lumen/contracts';
import { Avatar, Badge, Button, EmptyState, ListItem, space, useTheme } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import type { ErrorMessages } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AccountPaymentSheet } from './AccountPaymentSheet';
import { bancoApi } from './api';
import { Details } from './Details';
import { Done } from './Done';
import { useMoneyAction } from '@/purchases/useMoneyAction';
import { personName } from './useMovementText';

const load = async () => {
  const [{ requests }, { account }] = await Promise.all([bancoApi.requests(), bancoApi.status()]);
  return { requests, balanceCents: account?.balanceCents ?? 0 };
};

/** La petición ya no espera respuesta. */
const GONE: ErrorMessages = {
  CONFLICT: 'banco.requestGone',
  NOT_FOUND: 'banco.requestGone',
};

function RequestRow({
  request,
  last,
  onPay,
  onResolve,
}: {
  request: MoneyRequest;
  last: boolean;
  onPay: () => void;
  onResolve: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const euros = useEuros();
  const name = personName(request.person);
  const amount = euros(request.amountCents);
  const pending = request.status === 'pendiente';
  return (
    <View
      style={{
        gap: space[2],
        paddingBottom: space[3],
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: colors.border,
      }}
    >
      <ListItem
        leading={<Avatar name={name} verified={request.person.verified} />}
        title={name}
        amount={amount}
        subtitle={request.concept || undefined}
        trailing={
          pending ? undefined : <Badge label={t(`banco.requestStatus.${request.status}`)} />
        }
        last
      />
      {pending ? (
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          {request.mine ? null : (
            <Button
              label={t('banco.pay')}
              accessibilityLabel={t('banco.payTo', { name, amount })}
              small
              onPress={onPay}
            />
          )}
          <Button
            label={t(request.mine ? 'banco.withdraw' : 'banco.decline')}
            accessibilityLabel={t(request.mine ? 'banco.withdrawTo' : 'banco.declineTo', { name })}
            small
            variant="secondary"
            onPress={onResolve}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Peticiones de dinero (BAN-09): las que te hacen, para pagar o rechazar, y las que has hecho, para
 * retirarlas. Pagar pasa por la hoja de pago.
 */
export default function Requests() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { data, failed, reload } = useFocusedResource(load);
  const [paying, setPaying] = useState<MoneyRequest | null>(null);
  const [paid, setPaid] = useState<Movement | null>(null);
  // Si ya no está pendiente (la han retirado o se pagó en otro móvil), la lista se pone al día.
  const reloadIfGone = async <T,>(action: () => Promise<T>) => {
    try {
      return await action();
    } catch (error) {
      if (error instanceof ApiError && error.code in GONE) void reload();
      throw error;
    }
  };
  const pay = useMoneyAction(
    'pagar-peticion',
    async (id: string, idempotencyKey) => {
      const movement = await reloadIfGone(() => bancoApi.payRequest(id, idempotencyKey));
      setPaid(movement);
      setPaying(null);
    },
    GONE,
  );
  // Rechazar o retirar pide confirmación: no se puede deshacer y el otro lo ve.
  const [resolving, setResolving] = useState<MoneyRequest | null>(null);
  const resolve = async (request: MoneyRequest) => {
    await reloadIfGone(() =>
      request.mine ? bancoApi.cancelRequest(request.id) : bancoApi.declineRequest(request.id),
    );
    setResolving(null);
    await reload();
  };
  if (paid) {
    const name = paid.counterparty ? personName(paid.counterparty) : t('banco.someone');
    return (
      <Done
        title={t('banco.sentTitle')}
        headline={t('banco.sentHeadline', { amount: euros(-paid.amountCents), name })}
        text={t('banco.sentText')}
      >
        <Details rows={[{ label: t('banco.reference'), value: paid.reference }]} />
      </Done>
    );
  }
  const requests = data?.requests ?? [];
  const sections = [
    { title: t('banco.requestsToPay'), list: requests.filter((r) => !r.mine) },
    { title: t('banco.requestsMine'), list: requests.filter((r) => r.mine) },
  ].filter((section) => section.list.length);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.requests')} leading={<BackButton />} />}
    >
      {data && !requests.length ? (
        <EmptyState
          icon="descargar"
          title={t('banco.noRequests')}
          text={t('banco.noRequestsText')}
        />
      ) : null}
      {sections.map(({ title, list }) => (
        <ListSection key={title} title={title}>
          <View>
            {list.map((request, i) => (
              <RequestRow
                key={request.id}
                request={request}
                last={i === list.length - 1}
                onPay={() => setPaying(request)}
                onResolve={() => setResolving(request)}
              />
            ))}
          </View>
        </ListSection>
      ))}
      <AccountPaymentSheet
        visible={paying !== null}
        title={t('banco.confirmPayment')}
        amountCents={paying?.amountCents ?? null}
        balanceCents={data?.balanceCents ?? 0}
        details={
          paying
            ? [
                { label: t('banco.to'), value: personName(paying.person) },
                ...(paying.concept ? [{ label: t('banco.concept'), value: paying.concept }] : []),
              ]
            : []
        }
        note={t('banco.payRequestNote')}
        pay={{ ...pay, run: async () => (paying ? pay.run(paying.id) : undefined) }}
        onClose={() => setPaying(null)}
      />
      {resolving ? (
        <ConfirmSheet
          title={t(resolving.mine ? 'banco.withdraw' : 'banco.decline')}
          text={t(resolving.mine ? 'banco.withdrawText' : 'banco.declineText', {
            name: personName(resolving.person),
          })}
          messages={GONE}
          onConfirm={() => resolve(resolving)}
          onClose={() => setResolving(null)}
        />
      ) : null}
    </Screen>
  );
}
