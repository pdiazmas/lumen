import type { MoneyRequest } from '@lumen/contracts';
import { Avatar, Badge, Button, EmptyState, ListItem, PaymentSheet, space } from '@lumen/ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction, type ErrorMessages } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { bancoApi } from './api';
import { newOperationKey } from './money';
import { personName } from './useMovementText';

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
  const euros = useEuros();
  const name = personName(request.person);
  const amount = euros(request.amountCents);
  const pending = request.status === 'pendiente';
  return (
    <View style={{ gap: space[2], paddingBottom: pending ? space[3] : 0 }}>
      <ListItem
        leading={<Avatar name={name} verified={request.person.verified} />}
        title={name}
        amount={amount}
        subtitle={request.concept || undefined}
        trailing={
          pending ? undefined : <Badge label={t(`banco.requestStatus.${request.status}`)} />
        }
        last={last || pending}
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
  const { data, failed, reload } = useFocusedResource(bancoApi.requests);
  const [paying, setPaying] = useState<MoneyRequest | null>(null);
  const key = useRef(newOperationKey());
  // Si ya no está pendiente (la han retirado o se pagó en otro móvil), la lista se pone al día.
  const reloadIfGone = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      if (error instanceof ApiError && error.code in GONE) void reload();
      throw error;
    }
  };
  const pay = useAction(async () => {
    if (!paying) return;
    await reloadIfGone(() => bancoApi.payRequest(paying.id, key.current));
    setPaying(null);
    await reload();
  }, GONE);
  // Rechazar o retirar pide confirmación: no se puede deshacer y el otro lo ve.
  const [resolving, setResolving] = useState<MoneyRequest | null>(null);
  const resolve = async (request: MoneyRequest) => {
    await reloadIfGone(() =>
      request.mine ? bancoApi.cancelRequest(request.id) : bancoApi.declineRequest(request.id),
    );
    setResolving(null);
    await reload();
  };
  const requests = data?.requests ?? [];
  const sections = [
    { title: t('banco.requestsToPay'), list: requests.filter((r) => !r.mine) },
    { title: t('banco.requestsMine'), list: requests.filter((r) => r.mine) },
  ].filter((section) => section.list.length);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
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
                onPay={() => {
                  key.current = newOperationKey();
                  setPaying(request);
                }}
                onResolve={() => setResolving(request)}
              />
            ))}
          </View>
        </ListSection>
      ))}
      <PaymentSheet
        visible={paying !== null}
        title={t('banco.confirmPayment')}
        amount={paying ? euros(paying.amountCents) : ''}
        details={
          paying
            ? [
                { label: t('banco.to'), value: personName(paying.person) },
                ...(paying.concept ? [{ label: t('banco.concept'), value: paying.concept }] : []),
                { label: t('banco.fee'), value: euros(0) },
              ]
            : []
        }
        confirmLabel={t('banco.confirm')}
        cancelLabel={t('banco.cancel')}
        onConfirm={() => void pay.run()}
        onClose={() => setPaying(null)}
        loading={pay.busy}
        error={pay.error}
        note={t('banco.cannotCancel')}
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
