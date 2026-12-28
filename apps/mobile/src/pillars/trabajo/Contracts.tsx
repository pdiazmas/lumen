import type { WorkContract } from '@lumen/contracts';
import { Badge, Button, Card, PaymentSheet, Text, announce, space, SheetGroup } from '@lumen/ui';
import { router } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { isCompiled } from '@/pillars/registry';
import { useEuros } from '@/purchases/useEuros';
import { haptic } from '@/shell/haptics';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { LoadMore, type Paged } from '@/shell/LoadMore';
import { RatingSheet } from '@/shell/RatingSheet';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useSession } from '@/state/session';
import { trabajoApi } from './api';
import { AgreedHours } from './AgreedHours';
import { ContractDetails, useContractTexts } from './ContractDetails';
import {
  canAgreeHours,
  STATE_TONE,
  isFinished,
  isRateable,
  isUpcoming,
  paidHours,
  shiftOf,
  stateOf,
  wayOut,
} from './contractState';
import { useShiftHours, useWorkDayLabel } from './texts';

function ContractCard({ contract, onChanged }: { contract: WorkContract; onChanged: () => void }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const texts = useContractTexts();
  const dayLabel = useWorkDayLabel();
  const shiftHours = useShiftHours();
  const shift = shiftOf(contract);
  const [sheet, setSheet] = useState<'details' | 'cancel' | 'rate' | 'pay' | null>(null);
  // La clave de la operación nace al abrir la hoja de pago y se repite en los reintentos.
  const key = useRef<string | null>(null);
  const done = () => {
    setSheet(null);
    onChanged();
  };
  const party = texts.party(contract);
  const worker = contract.side === 'trabajador';
  const state = stateOf(contract);
  const owed = state === 'owed';
  // Con la cuenta cerrada solo se resuelve lo que se debe.
  const closed = useSession((s) => s.account?.status === 'closed');
  // Lo que está por venir, con el día de la semana y la hora; de lo ya cerrado basta la fecha.
  const when = isFinished(contract)
    ? texts.starts(contract)
    : [dayLabel(contract.startsOn), shift && shiftHours(contract.startsOn, shift)]
        .filter(Boolean)
        .join(' · ');
  const upcoming = !worker && state === 'signed' && !contract.workerGone && contract.totalCents;
  const out = wayOut(contract);
  const total = contract.totalCents ?? 0;
  const pay = useConfirmedAction(
    async () => {
      await trabajoApi.payShift(contract.id, { idempotencyKey: key.current! });
      haptic.success();
      announce(t('trabajo.said.paid', { name: party, amount: euros(total) }));
      done();
    },
    undefined,
    { reason: 'trabajo.confirmForPay' },
  );
  // El turno de cada semana se llama igual: el día es lo que distingue un botón de otro.
  const named = {
    name: party,
    title: [contract.jobTitle, dayLabel(contract.startsOn)].join(', '),
  };
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading
          title={contract.jobTitle}
          subtitle={`${party} · ${when}`}
          trailing={<Badge label={t(`trabajo.deal.state.${state}`)} tone={STATE_TONE[state]} />}
        />
        <Text>
          {contract.totalCents === null
            ? texts.pay(contract)
            : t('trabajo.deal.shiftTotal', { count: paidHours(contract), amount: euros(total) })}
        </Text>
        {isUpcoming(contract) && shift?.place ? <Text variant="bodySm">{shift.place}</Text> : null}
        {upcoming ? (
          <Text variant="bodySm" tone="inkMuted">
            {t('trabajo.deal.payFrom', { day: texts.starts(contract) })}
          </Text>
        ) : null}
        {contract.releaseAskedAt && ['owed', 'awaiting', 'signed'].includes(state) ? (
          <Text variant="bodySm">
            {t(worker ? 'trabajo.deal.releaseAsked' : 'trabajo.deal.releaseWaiting', named)}
          </Text>
        ) : null}
        {canAgreeHours(contract) ? (
          <AgreedHours contract={contract} party={party} onChanged={onChanged} />
        ) : null}
        {state === 'lost' ? <Text variant="bodySm">{t('trabajo.deal.lostText')}</Text> : null}
        {contract.needsAccount && isCompiled('banco') ? (
          <Text variant="bodySm">{t('trabajo.deal.needsAccount')}</Text>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {contract.needsAccount && isCompiled('banco') ? (
            <Button
              label={t('trabajo.deal.openAccount')}
              variant="solid"
              small
              onPress={() => router.push('/banco')}
            />
          ) : null}
          {out === 'accept' ? (
            <Button
              label={t('trabajo.deal.answer')}
              variant="solid"
              small
              accessibilityLabel={t('trabajo.deal.answerFor', named)}
              onPress={() => setSheet('cancel')}
            />
          ) : null}
          {worker && state === 'pending' ? (
            <Button
              label={t('trabajo.deal.review')}
              variant="solid"
              small
              accessibilityLabel={t('trabajo.deal.reviewFor', named)}
              onPress={() => setSheet('details')}
            />
          ) : null}
          {owed && !contract.askedHours ? (
            <Button
              label={t('trabajo.deal.payShift', { amount: euros(total) })}
              variant="solid"
              small
              accessibilityLabel={t('trabajo.deal.payTheShift', { ...named, amount: euros(total) })}
              onPress={() => {
                key.current ??= randomUUID();
                pay.reset();
                setSheet('pay');
              }}
            />
          ) : null}
          {isRateable(contract) && !closed ? (
            <Button
              label={t('trabajo.rate.action')}
              variant="secondary"
              small
              accessibilityLabel={t('trabajo.rate.title', named)}
              onPress={() => setSheet('rate')}
            />
          ) : null}
          {worker && state === 'pending' ? null : (
            <Button
              label={t('trabajo.deal.view')}
              variant="ghost"
              small
              accessibilityLabel={t('trabajo.deal.viewFor', named)}
              onPress={() => setSheet('details')}
            />
          )}
          {contract.myRating === null ? null : (
            <Badge
              label={t('trabajo.rate.mine', { count: contract.myRating, stars: contract.myRating })}
              icon="estrella"
            />
          )}
        </View>
      </View>
      <SheetGroup>
        {sheet === 'details' ? (
          <ContractDetails
            contract={contract}
            onDone={done}
            onCancel={() => setSheet('cancel')}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {sheet === 'cancel' && out ? (
          <ConfirmSheet
            title={t(`trabajo.deal.out.${out}.action`)}
            cancelLabel={t(out === 'accept' ? 'trabajo.deal.notNow' : 'trabajo.deal.keep')}
            text={t(`trabajo.deal.out.${out}.text`, named)}
            onConfirm={async () => {
              await trabajoApi.cancelContract(contract.id);
              announce(t(out === 'ask' ? 'trabajo.said.releaseAsked' : 'trabajo.said.released'));
              done();
            }}
            onClose={() => setSheet(null)}
          />
        ) : null}
      </SheetGroup>
      {sheet === 'rate' ? (
        // Valoración a la otra parte tras el trabajo (TRA-28).
        <RatingSheet
          title={t('trabajo.rate.title', named)}
          onSend={async (stars) => {
            await trabajoApi.rate(contract.id, { stars });
            announce(t('trabajo.said.rated'));
            done();
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {owed ? (
        <PaymentSheet
          visible={sheet === 'pay'}
          title={t('trabajo.deal.payTitle')}
          amount={euros(total)}
          details={[
            { label: t('trabajo.deal.payTo'), value: party },
            { label: t('trabajo.job'), value: contract.jobTitle },
            { label: t('trabajo.shiftDay'), value: when },
            {
              label: t('trabajo.deal.hours'),
              value: t('trabajo.deal.hoursAt', {
                count: paidHours(contract),
                amount: euros(contract.payCents),
              }),
            },
            { label: t('trabajo.deal.from'), value: t('trabajo.deal.wallet') },
          ]}
          confirmLabel={t('trabajo.deal.confirmPay')}
          cancelLabel={t('common.cancel')}
          onConfirm={() => void pay.run()}
          onClose={() => setSheet(null)}
          loading={pay.busy}
          error={pay.error}
        >
          <Text variant="bodySm" tone="inkMuted">
            {t('trabajo.deal.payGross')}
          </Text>
          {pay.sheet}
        </PaymentSheet>
      ) : null}
    </Card>
  );
}

/**
 * Contratos de una persona o de una empresa, con lo que toca hacer en cada uno (TRA-26 a 28).
 * Los que ya han acabado quedan plegados: llenaban la pantalla por delante de lo que sigue vivo.
 */
export function ContractList({
  title,
  contracts,
  list,
  failed,
  onChanged,
}: {
  /** Por defecto, «Contratos». */
  title?: string;
  /** `null` mientras no hayan cargado. */
  contracts: WorkContract[] | null;
  /** Para pedir los siguientes, si no se han leído todos. */
  list?: Paged;
  failed: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [showPast, setShowPast] = useState(false);
  if (!contracts) {
    // Que no carguen no puede parecer que no hay: podría haber uno por firmar o por pagar.
    return failed ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Text tone="danger" style={{ flex: 1 }}>
          {t('trabajo.contractsFailed')}
        </Text>
        <Button label={t('common.retry')} variant="secondary" small onPress={onChanged} />
      </View>
    ) : null;
  }
  if (!contracts.length) return null;
  const live = contracts.filter((contract) => !isFinished(contract));
  const past = contracts.length - live.length;
  return (
    <ListSection title={title ?? t('trabajo.deal.list')}>
      <View style={{ gap: space[3] }}>
        {(showPast ? [...live, ...contracts.filter((c) => !live.includes(c))] : live).map(
          (contract) => (
            <ContractCard key={contract.id} contract={contract} onChanged={onChanged} />
          ),
        )}
        {past ? (
          <Button
            label={
              showPast
                ? t('trabajo.deal.hidePast')
                : // Sin haberlos leído todos no se sabe cuántos son.
                  list?.next
                  ? t('trabajo.deal.showPastMore')
                  : t('trabajo.deal.showPast', { count: past })
            }
            variant="ghost"
            small
            flush
            expanded={showPast}
            onPress={() => setShowPast(!showPast)}
          />
        ) : null}
        {list && (showPast || !past) ? <LoadMore {...list} /> : null}
      </View>
    </ListSection>
  );
}
