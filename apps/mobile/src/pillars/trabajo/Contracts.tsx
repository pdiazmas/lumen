import { RATING_COMMENT_MAX, type WorkContract } from '@lumen/contracts';
import { Badge, Button, Card, KeyValue, PaymentSheet, Sheet, Text, space } from '@lumen/ui';
import type { BadgeTone } from '@lumen/ui';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { dayFromToday } from '@/shell/calendarDay';
import { haptic } from '@/shell/haptics';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { RatingSheet } from '@/shell/RatingSheet';
import { useFormatDate } from '@/shell/useFormatDate';
import { trabajoApi } from './api';

type State = 'owed' | 'pending' | 'signed' | 'paying' | 'paid' | 'cancelled' | 'refused';

const STATE_TONE: Record<State, BadgeTone> = {
  pending: 'warning',
  signed: 'success',
  paying: 'warning',
  paid: 'success',
  owed: 'warning',
  cancelled: 'neutral',
  refused: 'neutral',
};

/** En qué punto está el contrato: manda lo último que le ha pasado. */
function stateOf(contract: WorkContract): State {
  if (contract.cancelled) {
    return contract.cancelled.by === 'trabajador' ? 'refused' : 'cancelled';
  }
  if (contract.paidAt) return 'paid';
  if (contract.paying) return 'paying';
  if (!contract.workerSignedAt) return 'pending';
  // Un turno hecho y sin pagar no es lo mismo que uno por venir. A quien trabajó se le dice «Firmado».
  const due =
    contract.side === 'empresa' &&
    contract.totalCents !== null &&
    contract.startsOn <= dayFromToday(0);
  return due ? 'owed' : 'signed';
}

/** Turnos que la empresa ya puede pagar: van por delante de todo lo demás. */
export const isOwed = (contract: WorkContract) => stateOf(contract) === 'owed';

/** Contratos en los que ya no queda nada por hacer. */
const FINISHED: State[] = ['paid', 'cancelled', 'refused'];

function useContractTexts() {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate();
  const moment = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  return {
    /** Con quién es el contrato, visto desde mi lado. */
    party: (c: WorkContract) => (c.side === 'trabajador' ? c.companyName : c.workerName),
    pay: (c: WorkContract) => t(`trabajo.salary.${c.period}`, { amount: euros(c.payCents) }),
    starts: (c: WorkContract) => date(`${c.startsOn}T12:00:00Z`),
    signature: (at: string | null) => (at ? moment(at) : t('trabajo.deal.unsigned')),
  };
}

/**
 * El contrato completo (TRA-26). Se lee antes de firmar, que es un toque explícito, y se puede
 * volver a leer siempre. Sin firmar, la persona lo puede rechazar y la empresa, anular.
 */
function ContractDetails({
  contract,
  onDone,
  onCancel,
  onClose,
}: {
  contract: WorkContract;
  onDone: () => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const texts = useContractTexts();
  const sign = useAction(async () => {
    await trabajoApi.sign(contract.id);
    haptic.success();
    onDone();
  });
  const pending = stateOf(contract) === 'pending';
  const worker = contract.side === 'trabajador';
  return (
    <Sheet visible title={t('trabajo.deal.title')} onClose={onClose}>
      <View>
        <KeyValue label={t('trabajo.job')} value={contract.jobTitle} />
        <KeyValue label={t('trabajo.company')} value={contract.companyName} />
        <KeyValue label={t('trabajo.deal.worker')} value={contract.workerName} />
        <KeyValue label={t('trabajo.deal.pay')} value={texts.pay(contract)} />
        <KeyValue label={t('trabajo.agreement')} value={contract.agreement} />
        <KeyValue label={t('trabajo.deal.starts')} value={texts.starts(contract)} />
        {contract.totalCents === null ? null : (
          <KeyValue
            label={t('trabajo.deal.shift', { count: contract.hours ?? 0 })}
            value={euros(contract.totalCents)}
          />
        )}
        <KeyValue
          label={t('trabajo.deal.companySigned')}
          value={texts.signature(contract.companySignedAt)}
        />
        <KeyValue
          label={t('trabajo.deal.workerSigned', { name: contract.workerName })}
          value={texts.signature(contract.workerSignedAt)}
          last
        />
      </View>
      {contract.terms ? <Text>{contract.terms}</Text> : null}
      {pending && worker ? (
        <>
          <Text variant="bodySm" tone="inkMuted">
            {t('trabajo.deal.signText')}
          </Text>
          {sign.error ? (
            <Text tone="danger" accessibilityLiveRegion="polite">
              {sign.error}
            </Text>
          ) : null}
          <Button
            label={t('trabajo.deal.sign')}
            variant="primary"
            block
            loading={sign.busy}
            onPress={() => void sign.run()}
          />
        </>
      ) : null}
      {pending ? (
        <Button
          label={t(worker ? 'trabajo.deal.refuse' : 'trabajo.deal.void')}
          variant="ghost"
          block
          onPress={sign.busy ? undefined : onCancel}
        />
      ) : null}
    </Sheet>
  );
}

function ContractCard({ contract, onChanged }: { contract: WorkContract; onChanged: () => void }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const texts = useContractTexts();
  const [sheet, setSheet] = useState<'details' | 'cancel' | 'rate' | 'pay' | null>(null);
  // La clave de la operación nace al abrir la hoja de pago y se repite en los reintentos.
  const key = useRef<string | null>(null);
  const done = () => {
    setSheet(null);
    onChanged();
  };
  const pay = useAction(async () => {
    await trabajoApi.payShift(contract.id, { idempotencyKey: key.current! });
    haptic.success();
    done();
  });
  const party = texts.party(contract);
  const worker = contract.side === 'trabajador';
  const state = stateOf(contract);
  // Se paga y se valora lo trabajado: desde el día en que empieza.
  const started = contract.startsOn <= dayFromToday(0);
  const owed = state === 'owed';
  const upcoming = !worker && state === 'signed' && contract.totalCents !== null;
  const rateable = Boolean(contract.workerSignedAt) && started && contract.myRating === null;
  const total = contract.totalCents ?? 0;
  const named = { name: party, title: contract.jobTitle };
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading
          title={contract.jobTitle}
          subtitle={`${party} · ${texts.starts(contract)}`}
          trailing={<Badge label={t(`trabajo.deal.state.${state}`)} tone={STATE_TONE[state]} />}
        />
        <Text>
          {contract.totalCents === null
            ? texts.pay(contract)
            : t('trabajo.deal.shiftTotal', { count: contract.hours ?? 0, amount: euros(total) })}
        </Text>
        {upcoming ? (
          <Text variant="bodySm" tone="inkMuted">
            {t('trabajo.deal.payFrom', { day: texts.starts(contract) })}
          </Text>
        ) : null}
        {state === 'paying' && !worker ? (
          <Text variant="bodySm" tone="inkMuted">
            {t('trabajo.deal.payingText')}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {worker && state === 'pending' ? (
            <Button
              label={t('trabajo.deal.review')}
              variant="solid"
              small
              accessibilityLabel={t('trabajo.deal.reviewFor', named)}
              onPress={() => setSheet('details')}
            />
          ) : null}
          {owed ? (
            <Button
              label={t('trabajo.deal.payShift', { amount: euros(total) })}
              variant="solid"
              small
              accessibilityLabel={t('trabajo.deal.payTheShift', { ...named, amount: euros(total) })}
              onPress={() => {
                key.current ??= randomUUID();
                setSheet('pay');
              }}
            />
          ) : null}
          {rateable ? (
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
      {sheet === 'details' ? (
        <ContractDetails
          contract={contract}
          onDone={done}
          onCancel={() => setSheet('cancel')}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'cancel' ? (
        <ConfirmSheet
          title={t(worker ? 'trabajo.deal.refuse' : 'trabajo.deal.void')}
          text={t(worker ? 'trabajo.deal.refuseText' : 'trabajo.deal.voidText', named)}
          onConfirm={async () => {
            await trabajoApi.cancelContract(contract.id);
            done();
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'rate' ? (
        // Valoración a la otra parte tras el trabajo (TRA-28).
        <RatingSheet
          title={t('trabajo.rate.title', named)}
          commentMax={RATING_COMMENT_MAX}
          onSend={async (stars, comment) => {
            await trabajoApi.rate(contract.id, { stars, comment });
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
            { label: t('trabajo.deal.payTo'), value: contract.workerName },
            { label: t('trabajo.job'), value: contract.jobTitle },
            {
              label: t('trabajo.deal.hours'),
              value: t('trabajo.deal.hoursAt', {
                count: contract.hours ?? 0,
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
        />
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
  failed,
  onChanged,
}: {
  /** Por defecto, «Contratos». */
  title?: string;
  /** `null` mientras no hayan cargado. */
  contracts: WorkContract[] | null;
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
  const live = contracts.filter((contract) => !FINISHED.includes(stateOf(contract)));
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
            label={t(showPast ? 'trabajo.deal.hidePast' : 'trabajo.deal.showPast', { count: past })}
            variant="ghost"
            small
            onPress={() => setShowPast(!showPast)}
          />
        ) : null}
      </View>
    </ListSection>
  );
}
