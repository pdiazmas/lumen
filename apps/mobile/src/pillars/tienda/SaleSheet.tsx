import {
  AD_COMMISSION_PERCENT,
  RETURN_TEXT_MAX,
  SHOP_COMMISSION_PERCENT,
  TRACKING_MAX,
  shopOrderNumber,
  type SellerOrder,
} from '@lumen/contracts';
import { Button, KeyValue, Sheet, StatusText, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { useFormatDate } from '@/shell/useFormatDate';
import { sellerApi } from './api';
import { ClaimPhotos } from './ClaimPhotos';
import { CopyRow } from './CopyRow';
import { ReturnAddressSheet, TextSheet } from './TextSheet';
import {
  inReview,
  isClosed,
  itemTitle,
  lacksReturnAddress,
  stageOf,
  useOrderHelp,
  useSaleText,
} from './texts';

const DISPUTE_MIN = 5;

/** Sus números, sus fechas y cuánto se gana con ella. */
function Details({ order }: { order: SellerOrder }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'medium' });
  const { netCents, adCommissionCents, totalCents, payAt, status, promisedBy } = order;
  const earns = !isClosed(order);
  return (
    <View>
      {order.tracking && status !== 'enviado' ? (
        <CopyRow label={t('tienda.tracking')} value={order.tracking} />
      ) : null}
      {order.returnTracking ? (
        <CopyRow label={t('tienda.returnTracking')} value={order.returnTracking} />
      ) : null}
      <KeyValue label={t('tienda.orderNumber')} value={shopOrderNumber(order.id)} />
      <KeyValue label={t('tienda.sell.soldOn')} value={day(order.createdAt)} />
      {promisedBy && status === 'preparando' ? (
        <KeyValue label={t('tienda.sell.promised')} value={day(promisedBy)} />
      ) : null}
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

/** Enviarlo o, si ya va de camino, corregir el seguimiento: el campo y su botón, que va al pie. */
function useShipping(
  order: SellerOrder,
  onStep: OnStep,
  { focused, onUntracked }: { focused: boolean; onUntracked: () => void },
) {
  const { t } = useTranslation();
  const [tracking, setTracking] = useState(order.tracking);
  const typed = tracking.trim();
  const ship = useAction(() => onStep(() => sellerApi.ship(order.id, typed)));
  const { status } = order;
  const waiting = status === 'preparando';
  if (!waiting && status !== 'enviado' && (status !== 'incidencia' || inReview(order))) {
    return { field: null, button: null };
  }
  const field = (
    <TextField
      label={t('tienda.tracking')}
      help={t('tienda.sell.trackingHelp')}
      value={tracking}
      onChangeText={setTracking}
      autoFocus={focused}
      maxLength={TRACKING_MAX}
      autoCorrect={false}
      autoCapitalize="characters"
    />
  );
  const button = (
    <>
      <StatusText message={ship.error} />
      <Button
        label={t(waiting ? 'tienda.sell.ship' : 'tienda.sell.saveTracking')}
        variant={waiting ? 'solid' : 'secondary'}
        block
        loading={ship.busy}
        // Sin seguimiento no hay cómo demostrar que salió: se pregunta una vez.
        onPress={
          waiting && !typed
            ? onUntracked
            : waiting || typed !== order.tracking
              ? () => void ship.run()
              : undefined
        }
      />
    </>
  );
  return { field, button };
}

type Step = 'reject' | 'refund' | 'dispute' | 'explain';

/** Lo que puede hacer además de enviarlo. Lo delicado se confirma en otra hoja. */
function stepsOf(order: SellerOrder): Step[] {
  const { status, returnSentAt } = order;
  if (status === 'preparando') return ['reject'];
  // Sin contestar a tiempo también lo mira el equipo: aún puede contar su versión.
  if (inReview(order)) return order.disputeText ? ['refund'] : ['explain', 'refund'];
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
  const askHelp = useOrderHelp();
  const [step, setStep] = useState<Step | 'address' | 'untracked' | null>(null);
  const [why, setWhy] = useState('');
  const [address, setAddress] = useState('');
  // Dijo que quería añadir el número: al volver, el teclado ya está en su campo.
  const [adding, setAdding] = useState(false);
  const shipping = useShipping(order, onStep, {
    focused: adding,
    onUntracked: () => setStep('untracked'),
  });
  const { id, status, claimText, returnText, disputeText, decisionText } = order;
  const back = () => setStep(null);
  if (step === 'address') {
    return (
      <ReturnAddressSheet
        value={address}
        onChange={setAddress}
        onSend={(text) => onStep(() => sellerApi.saveReturnAddress(text))}
        onClose={back}
      />
    );
  }
  if (step === 'untracked') {
    return (
      <ConfirmSheet
        title={t('tienda.sell.untracked')}
        text={t('tienda.sell.untrackedText')}
        confirmLabel={t('tienda.sell.untrackedGo')}
        cancelLabel={t('tienda.sell.addTracking')}
        onClose={() => {
          setAdding(true);
          back();
        }}
        onConfirm={() => onStep(() => sellerApi.ship(id, ''))}
      />
    );
  }
  if (step === 'dispute' || step === 'explain') {
    return (
      <TextSheet
        title={t(`tienda.sell.${step}`)}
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
  const steps = stepsOf(order);
  return (
    <Sheet
      visible
      title={t(`tienda.sell.status.${stageOf(order)}`)}
      onClose={onClose}
      footer={
        shipping.button || steps.length ? (
          <>
            {shipping.button}
            {steps.map((item) => (
              <Button
                key={item}
                label={t(`tienda.sell.${item}`)}
                variant={item === 'reject' ? 'ghost' : 'secondary'}
                block
                onPress={() => setStep(item)}
              />
            ))}
          </>
        ) : undefined
      }
    >
      <Text tone="inkMuted">{describe(order)}</Text>
      {said ? <Text>{t('tienda.sell.buyerSays', { text: said })}</Text> : null}
      <ClaimPhotos ids={order.claimPhotoIds} />
      {disputeText ? <Text>{t('tienda.sell.youSaid', { text: disputeText })}</Text> : null}
      {decisionText ? <Text>{t('tienda.lumenSays', { text: decisionText })}</Text> : null}
      {lacksReturnAddress(order) ? (
        <Button label={t('tienda.sell.addAddressGo')} block onPress={() => setStep('address')} />
      ) : null}
      <View>
        {order.items.map((item) => (
          <Text key={`${item.productId}-${item.variantName}`}>{itemTitle(item)}</Text>
        ))}
      </View>
      {order.address ? (
        <CopyRow label={t('tienda.address')} value={`${order.recipient}, ${order.address}`} />
      ) : null}
      {shipping.field}
      <Details order={order} />
      <Button
        label={t('tienda.help')}
        variant="ghost"
        centered
        onPress={() => {
          onClose();
          askHelp(id);
        }}
      />
    </Sheet>
  );
}
