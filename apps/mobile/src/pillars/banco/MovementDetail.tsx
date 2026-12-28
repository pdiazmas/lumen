import { DISPUTE_WINDOW_DAYS, type Movement, type MovementDetails } from '@lumen/contracts';
import { announce, Badge, Button, IconButton, StatusText, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { euroText } from '@/shell/euroCents';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { Details } from './Details';
import { DisputeSheet } from './DisputeSheet';
import { formatIban } from './money';
import { NotMeAlert } from './NotMeAlert';
import { ReturnDebitSheet, useReturnLabel } from './ReturnDebitSheet';
import { ScamSheet } from './ScamSheet';
import { placeHref, useMovementOrigin } from './useMovementOrigin';
import { personName, useMovementText } from './useMovementText';

const DAY_MS = 86_400_000;
/** Pasado el plazo el servidor ya no admite la reclamación: el botón no se ofrece. */
const inDisputeWindow = (at: string) =>
  Date.now() - new Date(at).getTime() < DISPUTE_WINDOW_DAYS * DAY_MS;

/** Cómo está: una transferencia puede ir de camino, y un recibo o una compra, haberse devuelto. */
function StateBadge({ paid, details }: { paid: number; details: MovementDetails }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { refundedCents } = details;
  if (details.transfer?.arrivesOn) return <Badge label={t('banco.onTheWay')} tone="warning" />;
  if (details.debit?.returned || refundedCents === paid) {
    return <Badge label={t('banco.debits.returned')} />;
  }
  if (refundedCents) {
    const amounts = { refunded: euros(refundedCents), paid: euros(paid) };
    return <Badge label={t('banco.refundedPart', amounts)} />;
  }
  return <Badge label={t('banco.completed')} tone="success" icon="confirmar" />;
}

/** Un cargo con tarjeta: reclamarlo si salió mal (BAN-33) y rechazar los próximos de ese comercio (BAN-07). */
function CardChargeActions({
  movement,
  details,
  onChanged,
}: {
  movement: Movement;
  details: MovementDetails;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [sheet, setSheet] = useState<'block' | 'dispute' | null>(null);
  const merchant = movement.concept;
  const { dispute, merchantBlocked } = details;
  const unblock = useAction(async () => {
    await bancoApi.unblockMerchant(merchant);
    announce(t('banco.said.merchantUnblocked', { merchant }));
    await onChanged();
  });
  const done = async () => {
    setSheet(null);
    await onChanged();
  };
  return (
    <>
      {dispute ? (
        <Button
          label={t('banco.dispute.see', { status: t(`banco.dispute.status.${dispute.status}`) })}
          variant="secondary"
          block
          onPress={() => router.push('/banco/reclamaciones')}
        />
      ) : inDisputeWindow(movement.at) ? (
        <Button
          label={t('banco.dispute.open')}
          variant="ghost"
          block
          onPress={() => setSheet('dispute')}
        />
      ) : null}
      {merchantBlocked ? (
        <Text tone="inkMuted" align="center" accessibilityLiveRegion="polite">
          {t('banco.merchantBlocked', { merchant })}
        </Text>
      ) : null}
      <StatusText message={unblock.error} />
      <Button
        label={
          merchantBlocked ? t('banco.unblockMerchant', { merchant }) : t('banco.blockMerchant')
        }
        variant="ghost"
        block
        loading={unblock.busy}
        onPress={() => (merchantBlocked ? void unblock.run() : setSheet('block'))}
      />
      {sheet === 'dispute' ? (
        <DisputeSheet
          movementId={movement.id}
          merchant={merchant}
          onDone={() => void done()}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'block' ? (
        <ConfirmSheet
          title={t('banco.blockMerchant')}
          text={t('banco.blockMerchantText', { merchant })}
          messages={{ CONFLICT: 'banco.tooManyBlocks' }}
          onConfirm={async () => {
            await bancoApi.blockMerchant(merchant);
            announce(t('banco.merchantBlocked', { merchant }));
            await done();
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  );
}

/** Devolver un recibo desde su movimiento, mientras esté en plazo (BAN-39). */
function ReturnDebit({ movement, onReturned }: { movement: Movement; onReturned: () => unknown }) {
  const [open, setOpen] = useState(false);
  const label = useReturnLabel();
  const debit = {
    id: movement.id,
    creditor: movement.concept,
    amountCents: -movement.amountCents,
  };
  return (
    <>
      <Button label={label(debit)} variant="ghost" block onPress={() => setOpen(true)} />
      {open ? (
        <ReturnDebitSheet debit={debit} onReturned={onReturned} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

/** Detalle de un movimiento (m-ban-movimiento, BAN-02): sus datos y lo que se puede hacer con él. */
export default function MovementDetail() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, missing, reload } = useResource(
    useCallback(async () => {
      const [movement, details] = await Promise.all([
        bancoApi.movement(id),
        bancoApi.movementDetails(id),
      ]);
      return { movement, details };
    }, [id]),
  );
  const [scam, setScam] = useState(false);
  const { chargeId, place } = useMovementOrigin(id, data?.movement.kind);
  const dateTime = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const day = useFormatDate({ dateStyle: 'medium', timeZone: 'UTC' });
  const text = useMovementText();
  const header = (share?: () => void) => (
    <ScreenHeader
      title={t('banco.detail')}
      leading={<BackButton />}
      actions={
        share ? (
          <IconButton icon="compartir" label={t('banco.shareReceipt')} onPress={share} />
        ) : undefined
      }
    />
  );
  if (!data) {
    return (
      <Screen
        header={header()}
        onRefresh={reload}
        failed={failed}
        loading={!failed}
        missing={missing}
      >
        {null}
      </Screen>
    );
  }
  const { movement, details } = data;
  const { transfer } = details;
  const { kind, counterparty } = movement;
  const shown = text(movement);
  const paid = -movement.amountCents;
  // Lo devuelto ya no es un gasto que repartir.
  const kept = paid - (details.refundedCents ?? 0);
  const rows = [
    { label: t('banco.date'), value: dateTime(movement.at) },
    ...(transfer
      ? [
          { label: t('banco.iban'), value: formatIban(transfer.iban) },
          {
            label: t('banco.transferSpeed'),
            value: t(transfer.instant ? 'banco.instant' : 'banco.ordinary'),
          },
          ...(transfer.arrivesOn
            ? [
                {
                  label: t('banco.arrivesOn'),
                  value: day(`${transfer.arrivesOn}T12:00:00Z`),
                },
              ]
            : []),
        ]
      : []),
    ...(shown.note || transfer?.concept
      ? [{ label: t('banco.concept'), value: shown.note || transfer!.concept }]
      : []),
    { label: t('banco.reference'), value: movement.reference },
  ];
  const share = () =>
    void Share.share({
      message: [
        `${shown.title} · ${shown.amount}`,
        ...rows.map((row) => `${row.label}: ${row.value}`),
      ].join('\n'),
    });
  return (
    <Screen header={header(share)} onRefresh={reload}>
      <NotMeAlert />
      <View style={{ alignItems: 'center', gap: space[2] }}>
        <Text variant="amountXl" accessibilityRole="header">
          {shown.amount}
        </Text>
        <Text align="center">{shown.title}</Text>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <StateBadge paid={paid} details={details} />
          <Badge label={t(`banco.kind.${kind}`)} />
        </View>
      </View>
      <Details rows={rows} />
      {place ? (
        <Button
          label={t(`banco.place.${place.kind}`)}
          variant="secondary"
          block
          onPress={() => router.push(placeHref(place))}
        />
      ) : null}
      {chargeId ? (
        <Button
          label={t('banco.place.charge')}
          variant="ghost"
          block
          onPress={() =>
            router.push({ pathname: '/banco/movimiento/[id]', params: { id: chargeId } })
          }
        />
      ) : null}
      {kind === 'pago' && paid > 0 && counterparty ? (
        <Button
          label={t('banco.payAgain')}
          variant="secondary"
          block
          onPress={() =>
            router.push({
              pathname: '/banco/importe',
              params: {
                para: counterparty.accountId,
                importe: euroText(paid),
                concepto: movement.concept,
              },
            })
          }
        />
      ) : null}
      {/* Un gasto con otra gente se reparte desde aquí, con el importe ya puesto (BAN-12). */}
      {kept > 0 && kind !== 'hucha' ? (
        <Button
          label={t('banco.splitThis')}
          variant="secondary"
          block
          onPress={() =>
            router.push({
              pathname: '/banco/dividir',
              params: {
                importe: euroText(kept),
                concepto: kind === 'pago' ? movement.concept : shown.title,
              },
            })
          }
        />
      ) : null}
      {kind === 'tarjeta' && paid > 0 ? (
        <CardChargeActions movement={movement} details={details} onChanged={reload} />
      ) : null}
      {paid > 0 && (kind === 'pago' || transfer) ? (
        <Button label={t('banco.scam.open')} variant="ghost" block onPress={() => setScam(true)} />
      ) : null}
      {scam ? (
        <ScamSheet
          reference={movement.reference}
          person={
            counterparty
              ? { accountId: counterparty.accountId, name: personName(counterparty) }
              : undefined
          }
          onClose={() => setScam(false)}
        />
      ) : null}
      {details.debit?.returnable ? <ReturnDebit movement={movement} onReturned={reload} /> : null}
    </Screen>
  );
}
