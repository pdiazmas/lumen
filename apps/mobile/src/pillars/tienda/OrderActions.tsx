import {
  CLAIM_PHOTOS_MAX,
  RETURN_DAYS,
  RETURN_TEXT_MAX,
  TRACKING_MAX,
  type ShopOrder,
} from '@lumen/contracts';
import { Button, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { PhotoSlots } from '@/shell/PhotoSlots';
import { useFormatDate } from '@/shell/useFormatDate';
import { productPhotoUrl, tiendaApi } from './api';
import { TextSheet } from './TextSheet';
import { inReview } from './texts';

interface Props {
  order: ShopOrder;
  /** Da el paso y se queda con el pedido tal como lo ha dejado el servidor. */
  onStep: (step: () => Promise<ShopOrder>) => Promise<void>;
}

/** «Ya lo tengo»: desde ese momento corre el plazo de devolución y ya no se puede reclamar. */
export function ReceivedButton({ order, onStep }: Props) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const close = () => setAsking(false);
  return (
    <>
      <Button label={t('tienda.received')} block onPress={() => setAsking(true)} />
      {asking ? (
        <ConfirmSheet
          title={t('tienda.receivedTitle')}
          text={t('tienda.receivedText', { count: RETURN_DAYS })}
          confirmLabel={t('tienda.received')}
          cancelLabel={t('tienda.receivedNo')}
          onClose={close}
          onConfirm={async () => {
            await onStep(() => tiendaApi.receive(order.id));
            close();
          }}
        />
      ) : null}
    </>
  );
}

type Step = 'cancel' | 'claim' | 'return' | 'sent' | 'keep';

/** Lo que quien compró puede hacer con el pedido según cómo vaya. */
function stepsOf(order: ShopOrder): Step[] {
  const { status, canClaim, returnUntil, returnSentAt, returnAddress } = order;
  if (status === 'preparando') return ['cancel'];
  if (status === 'devolucion' && !returnSentAt && !inReview(order)) {
    return returnAddress ? ['sent', 'keep'] : ['keep'];
  }
  return [...(canClaim ? ['claim' as const] : []), ...(returnUntil ? ['return' as const] : [])];
}

/** Cancelar, reclamar o devolver un pedido (TIE-04, CUM-09). */
export function OrderActions({ order, onStep }: Props) {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'long' });
  const [step, setStep] = useState<Step | null>(null);
  const [text, setText] = useState('');
  const [photoIds, setPhotoIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const { id, shopName: shop, returnUntil, claimFrom, canClaim } = order;
  const values = { shop, amount: euros(order.totalCents) };
  const close = () => setStep(null);
  const done = async (next: () => Promise<ShopOrder>) => {
    await onStep(next);
    setText('');
    setPhotoIds([]);
    close();
  };
  const field = { value: text, onChange: setText, onClose: close };
  /** Se cuenta con palabras y, si ayuda, con fotos. */
  const shown = {
    ...field,
    label: t('tienda.whatHappened'),
    max: RETURN_TEXT_MAX,
    // Enviarlo mientras sube una la dejaría fuera.
    valid: !uploading,
    children: (
      <View style={{ gap: space[2] }}>
        <Text variant="label">{t('tienda.claimPhotos')}</Text>
        <Text variant="bodySm" tone="inkMuted">
          {t('tienda.claimPhotosText', { count: CLAIM_PHOTOS_MAX })}
        </Text>
        <PhotoSlots
          photos={photoIds}
          min={0}
          max={CLAIM_PHOTOS_MAX}
          url={productPhotoUrl}
          upload={tiendaApi.uploadPhoto}
          onChange={setPhotoIds}
          onBusy={setUploading}
        />
      </View>
    ),
  };
  return (
    <>
      <View style={{ gap: space[2] }}>
        {stepsOf(order).map((item) => (
          <Button
            key={item}
            label={t(`tienda.${item}`)}
            variant="secondary"
            block
            onPress={() => setStep(item)}
          />
        ))}
        {returnUntil ? (
          <Text variant="bodySm" tone="inkMuted" align="center">
            {t('tienda.returnUntil', { date: day(returnUntil) })}
          </Text>
        ) : null}
        {claimFrom && !canClaim ? (
          <Text variant="bodySm" tone="inkMuted" align="center">
            {t('tienda.claimFrom', { date: day(claimFrom) })}
          </Text>
        ) : null}
      </View>
      {step === 'cancel' || step === 'keep' ? (
        <ConfirmSheet
          title={t(`tienda.${step}`)}
          text={t(`tienda.${step}Text`, values)}
          cancelLabel={t(`tienda.${step}No`)}
          danger={step === 'cancel'}
          onClose={close}
          onConfirm={() => done(() => tiendaApi[step](id))}
        />
      ) : null}
      {step === 'claim' ? (
        <TextSheet
          {...shown}
          title={t('tienda.claim')}
          text={t('tienda.claimText', values)}
          sendLabel={t('tienda.claimSend')}
          onSend={(typed) => done(() => tiendaApi.claim(id, { text: typed, photoIds }))}
        />
      ) : null}
      {step === 'return' ? (
        <TextSheet
          {...shown}
          title={t('tienda.returnTitle')}
          text={t('tienda.returnSteps', values)}
          sendLabel={t('tienda.returnSend')}
          onSend={(typed) => done(() => tiendaApi.askReturn(id, { text: typed, photoIds }))}
        />
      ) : null}
      {step === 'sent' ? (
        <TextSheet
          {...field}
          title={t('tienda.sent')}
          text={t('tienda.sentText', values)}
          label={t('tienda.tracking')}
          max={TRACKING_MAX}
          line
          sendLabel={t('tienda.sentSend')}
          onSend={(typed) => done(() => tiendaApi.sendReturn(id, typed))}
        />
      ) : null}
    </>
  );
}
