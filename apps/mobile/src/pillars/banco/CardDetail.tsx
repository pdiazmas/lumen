import {
  CARD_CATEGORIES,
  CARD_LIMIT_OPTIONS_CENTS,
  type Card,
  type CardControls,
  type CardDecline,
  type CardDetails,
} from '@lumen/contracts';
import {
  announce,
  Button,
  Chip,
  ListItem,
  SecurityAlert,
  Switch,
  Text,
  space,
  StatusText,
} from '@lumen/ui';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { unlessGone } from '@/api/unlessGone';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';
import { CardFace } from './CardFace';
import { CardSecrets } from './CardSecrets';
import { SimulatedPurchase } from './SimulatedPurchase';
import { useCardControls } from './useCardControls';

/** Los dos botones van en fila si caben enteros; si no, uno debajo del otro. */
const ACTION = { flexGrow: 1, flexBasis: 'auto' } as const;

const CHANNEL_CONTROLS = [
  { control: 'online', label: 'banco.controlOnline' },
  { control: 'contactless', label: 'banco.controlContactless' },
  { control: 'abroad', label: 'banco.controlAbroad' },
  { control: 'atm', label: 'banco.controlAtm' },
] as const satisfies { control: keyof CardControls; label: string }[];

/** Controles de la tarjeta (BAN-06, BAN-42): cada cambio se guarda al momento. */
function Controls({
  card,
  controls,
  onChange,
}: {
  card: Card;
  controls: CardControls;
  onChange: (change: Partial<CardControls>) => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  return (
    <>
      <ListSection title={t('banco.controls')}>
        <View>
          {CHANNEL_CONTROLS.map(({ control, label }, i) => (
            <Switch
              key={control}
              label={t(label)}
              value={controls[control]}
              onChange={(value) => onChange({ [control]: value })}
              last={i === CHANNEL_CONTROLS.length - 1}
            />
          ))}
        </View>
      </ListSection>
      <ListSection title={t('banco.monthlyLimit')} radiogroup>
        <View style={{ gap: space[2] }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {CARD_LIMIT_OPTIONS_CENTS.map((limit) => (
              <Chip
                key={limit}
                label={euros(limit)}
                selected={controls.monthlyLimitCents === limit}
                onPress={() => onChange({ monthlyLimitCents: limit })}
              />
            ))}
          </View>
          <Text variant="bodySm" tone="inkMuted">
            {t('banco.spentThisMonth', {
              spent: euros(card.spentThisMonthCents),
              limit: euros(controls.monthlyLimitCents),
            })}
          </Text>
        </View>
      </ListSection>
      <ListSection title={t('banco.blockCategories')}>
        <View>
          {CARD_CATEGORIES.map((category, i) => (
            <Switch
              key={category}
              label={t(`banco.categories.${category}`)}
              value={controls.blockedCategories.includes(category)}
              onChange={(blocked) =>
                onChange({
                  blockedCategories: blocked
                    ? [...controls.blockedCategories, category]
                    : controls.blockedCategories.filter((c) => c !== category),
                })
              }
              last={i === CARD_CATEGORIES.length - 1}
            />
          ))}
        </View>
      </ListSection>
    </>
  );
}

/** Las últimas compras que la tarjeta no dejó pasar, con el motivo. */
function Declines({ declines }: { declines: CardDecline[] }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  if (!declines.length) return null;
  return (
    <ListSection title={t('banco.declined')}>
      <View>
        {declines.map((item, i) => (
          <ListItem
            key={item.id}
            icon="tarjeta"
            title={item.merchant}
            amount={euros(item.amountCents)}
            subtitle={`${date(item.at)} · ${t(`banco.declineReason.${item.reason}`)}`}
            fullText
            last={i === declines.length - 1}
          />
        ))}
      </View>
    </ListSection>
  );
}

/** Una tarjeta (m-ban-tarjeta): ver datos, congelar, controles y, en pruebas, simular una compra. */
export default function CardDetail() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => {
    const [card, { sandbox }, { declines }] = await Promise.all([
      bancoApi.card(id),
      bancoApi.status(),
      bancoApi.cardDeclines(id),
    ]);
    return { card, sandbox, declines };
  }, [id]);
  const { data, failed, missing, reload } = useResource(load);
  const [changed, setChanged] = useState<Card | null>(null);
  const [details, setDetails] = useState<CardDetails | null>(null);
  const [sheet, setSheet] = useState<'purchase' | 'cancel' | null>(null);
  const [bought, setBought] = useState<string | null>(null);
  // El número completo no se queda en pantalla al salir de ella.
  useFocusEffect(useCallback(() => () => setDetails(null), []));
  // Lo cambiado aquí vale hasta que llega la tarjeta de nuevo: si al recargar no hay red, se queda.
  useEffect(() => setChanged(null), [data]);
  const card = changed ?? data?.card;
  const controls = useCardControls(card, setChanged);
  // Descongelar, activar y abrir controles también: una sesión robada no basta (R7A-01).
  const freeze = useConfirmedAction(
    async (frozen: boolean) => {
      setChanged(await bancoApi.updateCard(id, { frozen }));
      announce(t(frozen ? 'banco.said.frozen' : 'banco.said.unfrozen'));
    },
    undefined,
    { reason: 'banco.confirmFor.unfreeze' },
  );
  // Ver el número completo pide confirmar la identidad (SEG-72).
  const reveal = useConfirmedAction(
    async () => setDetails(await bancoApi.cardDetails(id)),
    undefined,
    { reason: 'banco.confirmFor.details' },
  );
  const activate = useConfirmedAction(
    async () => {
      setChanged(await bancoApi.activateCard(id));
      announce(t('banco.said.activated'));
    },
    undefined,
    { reason: 'banco.confirmFor.activate' },
  );
  const cancel = async () => {
    await unlessGone(bancoApi.cancelCard(id));
    router.back();
  };
  const error = controls.error ?? freeze.error ?? reveal.error ?? activate.error;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing}
      header={
        <ScreenHeader
          title={card ? t(`banco.cardTitle.${card.kind}`) : t('banco.cards')}
          leading={<BackButton />}
        />
      }
    >
      {card ? (
        <>
          <CardFace card={card} />
          {card.status === 'pedida' ? (
            <SecurityAlert
              tone="info"
              icon="tarjeta"
              title={t('banco.cardStatus.pedida')}
              text={t('banco.onItsWay')}
              actions={
                <Button
                  label={t('banco.activateCard')}
                  small
                  loading={activate.busy}
                  onPress={() => void activate.run()}
                />
              }
            />
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
              <View style={ACTION}>
                <Button
                  label={t(details ? 'banco.hideDetails' : 'banco.showDetails')}
                  variant="secondary"
                  icon={details ? 'ocultar' : 'ver'}
                  block
                  loading={reveal.busy}
                  onPress={() => (details ? setDetails(null) : void reveal.run())}
                />
              </View>
              <View style={ACTION}>
                <Button
                  label={t(card.status === 'congelada' ? 'banco.unfreeze' : 'banco.freeze')}
                  variant="secondary"
                  icon="candado"
                  block
                  loading={freeze.busy}
                  onPress={() => void freeze.run(card.status !== 'congelada')}
                />
              </View>
            </View>
          )}
          {details ? <CardSecrets details={details} onHide={() => setDetails(null)} /> : null}
          <StatusText message={error} />
          <StatusText message={controls.notice} tone="inkMuted" />
          <Controls
            card={card}
            controls={controls.shown(card.controls)}
            onChange={controls.change}
          />
          <Declines declines={data?.declines ?? []} />
          {data?.sandbox && card.status !== 'pedida' ? (
            <SecurityAlert
              tone="info"
              title={t('banco.simulatePurchase')}
              text={bought ?? t('banco.simulateText')}
              actions={
                <Button
                  label={t('banco.simulatePurchase')}
                  small
                  variant="secondary"
                  onPress={() => setSheet('purchase')}
                />
              }
            />
          ) : null}
          <Button
            label={t('banco.cancelCard')}
            variant="ghost"
            onPress={() => setSheet('cancel')}
          />
        </>
      ) : null}
      {reveal.sheet}
      {freeze.sheet}
      {activate.sheet}
      {controls.sheet}
      {sheet === 'purchase' ? (
        <SimulatedPurchase
          cardId={id}
          onClose={() => {
            setSheet(null);
            // Una compra rechazada queda en la lista de abajo.
            void reload();
          }}
          onDone={(movement) => {
            setSheet(null);
            setBought(t('banco.purchaseDone', { amount: euros(-movement.amountCents) }));
            if (card?.kind === 'desechable') router.back();
            else void reload();
          }}
        />
      ) : null}
      {sheet === 'cancel' ? (
        <ConfirmSheet
          title={t('banco.cancelCard')}
          text={t('banco.cancelCardText')}
          danger
          cancelLabel={t('banco.keepCard')}
          onConfirm={cancel}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </Screen>
  );
}
