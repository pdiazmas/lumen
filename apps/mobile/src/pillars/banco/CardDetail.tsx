import {
  CARD_CATEGORIES,
  CARD_LIMIT_OPTIONS_CENTS,
  type Card,
  type CardControls,
  type CardDetails,
  type CardUpdate,
} from '@lumen/contracts';
import { Button, Chip, EmptyState, SecurityAlert, Sheet, Switch, Text, space } from '@lumen/ui';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { bancoApi } from './api';
import { CardFace } from './CardFace';
import { Details } from './Details';
import { SimulatedPurchase } from './SimulatedPurchase';

const CHANNEL_CONTROLS = [
  { control: 'online', label: 'banco.controlOnline' },
  { control: 'contactless', label: 'banco.controlContactless' },
  { control: 'abroad', label: 'banco.controlAbroad' },
  { control: 'atm', label: 'banco.controlAtm' },
] as const satisfies { control: keyof CardControls; label: string }[];

const PAN_GROUP = /(\d{4})(?=\d)/g;

/** Controles de la tarjeta (BAN-06, BAN-42): cada cambio se guarda al momento. */
function Controls({ card, onChange }: { card: Card; onChange: (body: CardUpdate) => void }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { controls } = card;
  const set = (change: Partial<CardControls>) => onChange({ controls: change });
  return (
    <>
      <ListSection title={t('banco.controls')}>
        <View>
          {CHANNEL_CONTROLS.map(({ control, label }, i) => (
            <Switch
              key={control}
              label={t(label)}
              value={controls[control]}
              onChange={(value) => set({ [control]: value })}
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
                onPress={() => set({ monthlyLimitCents: limit })}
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
                set({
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

/** Una tarjeta (m-ban-tarjeta): ver datos, congelar, controles y, en pruebas, simular una compra. */
export default function CardDetail() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(
    async () => ({ card: await bancoApi.card(id), sandbox: (await bancoApi.status()).sandbox }),
    [id],
  );
  const { data, failed, missing, reload } = useResource(load);
  const [changed, setChanged] = useState<Card | null>(null);
  const [details, setDetails] = useState<CardDetails | null>(null);
  const [sheet, setSheet] = useState<'purchase' | 'cancel' | null>(null);
  const [bought, setBought] = useState<string | null>(null);
  // El número completo no se queda en pantalla al salir de ella.
  useFocusEffect(useCallback(() => () => setDetails(null), []));
  const card = changed ?? data?.card;
  const update = useAction(async (body: CardUpdate) =>
    setChanged(await bancoApi.updateCard(id, body)),
  );
  // Ver el número completo pide confirmar la identidad (SEG-72).
  const reveal = useConfirmedAction(async () => setDetails(await bancoApi.cardDetails(id)));
  const activate = useAction(async () => setChanged(await bancoApi.activateCard(id)));
  const cancel = useAction(async () => {
    await bancoApi.cancelCard(id);
    router.back();
  });
  const error = update.error ?? reveal.error ?? activate.error;
  return (
    <Screen
      header={
        <ScreenHeader
          title={card ? t(`banco.cardTitle.${card.kind}`) : t('banco.cards')}
          leading={<BackButton />}
        />
      }
    >
      {failed || missing ? <EmptyState icon="tarjeta" title={t('banco.loadFailed')} /> : null}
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
            <View style={{ flexDirection: 'row', gap: space[3] }}>
              <View style={{ flex: 1 }}>
                <Button
                  label={t(details ? 'banco.hideDetails' : 'banco.showDetails')}
                  variant="secondary"
                  icon={details ? 'ocultar' : 'ver'}
                  block
                  loading={reveal.busy}
                  onPress={() => (details ? setDetails(null) : void reveal.run())}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={t(card.status === 'congelada' ? 'banco.unfreeze' : 'banco.freeze')}
                  variant="secondary"
                  icon="candado"
                  block
                  loading={update.busy}
                  onPress={() => void update.run({ frozen: card.status !== 'congelada' })}
                />
              </View>
            </View>
          )}
          {details ? (
            <Details
              rows={[
                { label: t('banco.cardNumber'), value: details.pan.replace(PAN_GROUP, '$1 ') },
                { label: t('banco.expiry'), value: details.expiry },
                { label: t('banco.cvv'), value: details.cvv },
              ]}
            />
          ) : null}
          {error ? <Text tone="danger">{error}</Text> : null}
          <Controls card={card} onChange={(body) => void update.run(body)} />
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
      {sheet === 'purchase' ? (
        <SimulatedPurchase
          cardId={id}
          onClose={() => setSheet(null)}
          onDone={(movement) => {
            setSheet(null);
            setBought(t('banco.purchaseDone', { amount: euros(-movement.amountCents) }));
            setChanged(null);
            if (card?.kind === 'desechable') router.back();
            else void reload();
          }}
        />
      ) : null}
      <Sheet
        visible={sheet === 'cancel'}
        title={t('banco.cancelCard')}
        onClose={() => setSheet(null)}
      >
        <Text tone="inkMuted">{t('banco.cancelCardText')}</Text>
        {cancel.error ? <Text tone="danger">{cancel.error}</Text> : null}
        <Button
          label={t('banco.cancelCard')}
          variant="danger"
          block
          loading={cancel.busy}
          onPress={() => void cancel.run()}
        />
      </Sheet>
    </Screen>
  );
}
