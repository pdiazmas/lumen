import { DISPUTE_WINDOW_DAYS } from '@lumen/contracts';
import { Badge, Button, EmptyState, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { euroText } from '@/shell/euroCents';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { Details } from './Details';
import { DisputeSheet } from './DisputeSheet';
import { useMovementText } from './useMovementText';

const DAY_MS = 86_400_000;
/** Pasado el plazo el servidor ya no admite la reclamación: el botón no se ofrece. */
const inDisputeWindow = (at: string) =>
  Date.now() - new Date(at).getTime() < DISPUTE_WINDOW_DAYS * DAY_MS;

/** Detalle de un movimiento (m-ban-movimiento, BAN-02). */
export default function MovementDetail() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: movement, failed } = useResource(useCallback(() => bancoApi.movement(id), [id]));
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const text = useMovementText();
  const shown = movement ? text(movement) : null;
  const [blocking, setBlocking] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const [disputed, setDisputed] = useState(false);
  const block = async (merchant: string) => {
    await bancoApi.blockMerchant(merchant);
    setBlocking(false);
    setBlocked(true);
  };
  return (
    <Screen header={<ScreenHeader title={t('banco.detail')} leading={<BackButton />} />}>
      {failed ? <EmptyState icon="sin-conexion" title={t('banco.loadFailed')} /> : null}
      {movement && shown ? (
        <>
          <View style={{ alignItems: 'center', gap: space[2] }}>
            <Text variant="amountXl" accessibilityRole="header">
              {shown.amount}
            </Text>
            <Text>{shown.title}</Text>
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <Badge label={t('banco.completed')} tone="success" icon="confirmar" />
              <Badge label={t(`banco.kind.${movement.kind}`)} />
            </View>
          </View>
          <Details
            rows={[
              { label: t('banco.date'), value: date(movement.at) },
              ...(shown.note ? [{ label: t('banco.concept'), value: shown.note }] : []),
              { label: t('banco.reference'), value: movement.reference },
            ]}
          />
          {/* Un gasto con otra gente se reparte desde aquí, con el importe ya puesto (BAN-12). */}
          {movement.amountCents < 0 && movement.kind !== 'hucha' ? (
            <Button
              label={t('banco.splitThis')}
              variant="secondary"
              block
              onPress={() =>
                router.push({
                  pathname: '/banco/dividir',
                  params: {
                    importe: euroText(-movement.amountCents),
                    concepto: movement.kind === 'pago' ? movement.concept : shown.title,
                  },
                })
              }
            />
          ) : null}
          {/* Un cobro con tarjeta que no se quiere repetir: se rechaza ese comercio (BAN-07). */}
          {movement.kind === 'tarjeta' && movement.amountCents < 0 ? (
            blocked ? (
              <Text tone="inkMuted" accessibilityLiveRegion="polite">
                {t('banco.merchantBlocked', { merchant: movement.concept })}
              </Text>
            ) : (
              <Button
                label={t('banco.blockMerchant')}
                variant="ghost"
                block
                onPress={() => setBlocking(true)}
              />
            )
          ) : null}
          {/* Un cargo con tarjeta que no se reconoce o salió mal se reclama desde aquí (BAN-33). */}
          {movement.kind === 'tarjeta' && movement.amountCents < 0 ? (
            disputed ? (
              <Text tone="inkMuted" accessibilityLiveRegion="polite">
                {t('banco.dispute.sent')}
              </Text>
            ) : inDisputeWindow(movement.at) ? (
              <Button
                label={t('banco.dispute.open')}
                variant="ghost"
                block
                onPress={() => setDisputing(true)}
              />
            ) : null
          ) : null}
          {disputing ? (
            <DisputeSheet
              movementId={movement.id}
              merchant={movement.concept}
              onDone={() => {
                setDisputing(false);
                setDisputed(true);
              }}
              onClose={() => setDisputing(false)}
            />
          ) : null}
          {blocking ? (
            <ConfirmSheet
              title={t('banco.blockMerchant')}
              text={t('banco.blockMerchantText', { merchant: movement.concept })}
              messages={{ CONFLICT: 'banco.tooManyBlocks' }}
              onConfirm={() => block(movement.concept)}
              onClose={() => setBlocking(false)}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
