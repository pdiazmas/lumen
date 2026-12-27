import {
  AD_COMMISSION_PERCENT,
  RETURN_TEXT_MAX,
  SHOP_COMMISSION_PERCENT,
  TRACKING_MAX,
  type SellerOrder,
} from '@lumen/contracts';
import { Button, KeyValue, Sheet, StatusText, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { useFormatDate } from '@/shell/useFormatDate';
import { sellerApi } from './api';
import { CopyRow } from './CopyRow';
import { TextSheet } from './TextSheet';
import {
  inReview,
  isClosed,
  itemTitle,
  lacksReturnAddress,
  orderNumber,
  useSaleText,
} from './texts';

const DISPUTE_MIN = 5;

/** A dónde va, sus fechas y cuánto se gana con ella. */
function Details({ order }: { order: SellerOrder }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'medium' });
  const { netCents, adCommissionCents, totalCents, payAt, status } = order;
  const earns = !isClosed(order);
  return (
    <View>
      {order.address ? (
        <CopyRow label={t('tienda.address')} value={`${order.recipient}, ${order.address}`} />
      ) : null}
      {order.tracking && status !== 'enviado' ? (
        <CopyRow label={t('tienda.tracking')} value={order.tracking} />
      ) : null}
      {order.returnTracking ? (
        <CopyRow label={t('tienda.returnTracking')} value={order.returnTracking} />
      ) : null}
      <KeyValue label={t('tienda.orderNumber')} value={orderNumber(order.id)} />
      <KeyValue label={t('tienda.sell.soldOn')} value={day(order.createdAt)} />
      <KeyValue label={t('tienda.sell.paidByBuyer')} value={euros(totalCents)} last={!earns} />
      {earns ? (
        <>
          <KeyValue
            label={t('tienda.sell.commission', { percent: SHOP_COMMISSION_PERCENT })}
            value={euros(netCents + adCommissionCents - totalCents)}
          />
          {adCommissionCents ? (
            <KeyValue
              label={t('tienda.sell.adCommission', { percent: AD_COMMISSION_PERCENT })}
              value={euros(-adCommissionCents)}
            />
          ) : null}
          <KeyValue
            label={t(order.paid ? 'tienda.sell.collected' : 'tienda.sell.net')}
            value={euros(netCents)}
            last={!payAt || order.paid}
            strong
          />
          {payAt && !order.paid ? (
            <KeyValue label={t('tienda.sell.payAt')} value={day(payAt)} last />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

type OnStep = (step: () => Promise<unknown>) => Promise<void>;

/** Enviarlo o, si ya va de camino, corregir el seguimiento. */
function Shipping({ order, onStep }: { order: SellerOrder; onStep: OnStep }) {
  const { t } = useTranslation();
  const [tracking, setTracking] = useState(order.tracking);
  const typed = tracking.trim();
  const ship = useAction(() => onStep(() => sellerApi.ship(order.id, typed)));
  const waiting = order.status === 'preparando';
  return (
    <View style={{ gap: space[3] }}>
      <TextField
        label={t('tienda.tracking')}
        help={t('tienda.sell.trackingHelp')}
        value={tracking}
        onChangeText={setTracking}
        maxLength={TRACKING_MAX}
        autoCorrect={false}
        autoCapitalize="characters"
      />
      <StatusText message={ship.error} />
      <Button
        label={t(waiting ? 'tienda.sell.ship' : 'tienda.sell.saveTracking')}
        variant={waiting ? 'solid' : 'secondary'}
        block
        loading={ship.busy}
        onPress={waiting || typed !== order.tracking ? () => void ship.run() : undefined}
      />
    </View>
  );
}

type Step = 'reject' | 'refund' | 'dispute';

/** Lo que puede hacer además de enviarlo. Lo delicado se confirma en otra hoja. */
function stepsOf(order: SellerOrder): Step[] {
  const { status, returnSentAt } = order;
  if (status === 'preparando') return ['reject'];
  if (inReview(order)) return ['refund'];
  if (status === 'incidencia') return ['dispute', 'refund'];
  if (status === 'devolucion') return returnSentAt ? ['refund', 'dispute'] : ['refund'];
  return [];
}

/** Una venta (TIE-09): a dónde va, cuánto se cobra por ella y lo que toca hacer. */
export function SaleSheet({
  order,
  onStep,
  onClose,
}: {
  order: SellerOrder;
  /** Hace el paso, pone la venta al día y cierra la hoja. */
  onStep: OnStep;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const describe = useSaleText();
  const [step, setStep] = useState<Step | null>(null);
  const [why, setWhy] = useState('');
  const { id, status, claimText, returnText, disputeText } = order;
  const back = () => setStep(null);
  if (step === 'dispute') {
    return (
      <TextSheet
        title={t('tienda.sell.dispute')}
        text={t('tienda.sell.disputeText')}
        label={t('tienda.whatHappened')}
        value={why}
        onChange={setWhy}
        min={DISPUTE_MIN}
        max={RETURN_TEXT_MAX}
        sendLabel={t('tienda.sell.disputeSend')}
        onSend={(text) => onStep(() => sellerApi.dispute(id, { text }))}
        onClose={back}
      />
    );
  }
  if (step) {
    return (
      <ConfirmSheet
        title={t(`tienda.sell.${step}`)}
        text={t(`tienda.sell.${step}Text`, { amount: euros(order.totalCents) })}
        cancelLabel={t('tienda.sell.goBack')}
        onClose={back}
        onConfirm={() => onStep(() => sellerApi[step](id))}
      />
    );
  }
  const said =
    status === 'devolucion' || status === 'devuelto' ? returnText || claimText : claimText;
  const shipping =
    status === 'preparando' ||
    status === 'enviado' ||
    (status === 'incidencia' && !inReview(order));
  return (
    <Sheet visible title={t(`tienda.sell.status.${status}`)} onClose={onClose}>
      <Text tone="inkMuted">{describe(order)}</Text>
      {said ? <Text>{t('tienda.sell.buyerSays', { text: said })}</Text> : null}
      {disputeText ? <Text>{t('tienda.sell.youSaid', { text: disputeText })}</Text> : null}
      {lacksReturnAddress(order) ? (
        <Button
          label={t('tienda.sell.addAddressGo')}
          block
          onPress={() => {
            onClose();
            router.push('/tienda/mi-tienda');
          }}
        />
      ) : null}
      <View>
        {order.items.map((item) => (
          <Text key={`${item.productId}-${item.variantName}`}>{itemTitle(item)}</Text>
        ))}
      </View>
      <Details order={order} />
      {shipping ? <Shipping order={order} onStep={onStep} /> : null}
      <View style={{ gap: space[2] }}>
        {stepsOf(order).map((item) => (
          <Button
            key={item}
            label={t(`tienda.sell.${item}`)}
            variant={item === 'reject' ? 'ghost' : 'secondary'}
            block
            onPress={() => setStep(item)}
          />
        ))}
      </View>
    </Sheet>
  );
}
