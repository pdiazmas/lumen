import { RATING_COMMENT_MAX, type WorkContract } from '@lumen/contracts';
import {
  Badge,
  Button,
  Card,
  Chip,
  KeyValue,
  PaymentSheet,
  Sheet,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { haptic } from '@/shell/haptics';
import { ListSection } from '@/shell/ListSection';
import { useFormatDate } from '@/shell/useFormatDate';
import { trabajoApi } from './api';
import { CardHeading } from './CardHeading';

const STARS = [1, 2, 3, 4, 5] as const;

function useContractTexts() {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate();
  return {
    /** Con quién es el contrato, visto desde mi lado. */
    party: (c: WorkContract) => (c.side === 'trabajador' ? c.companyName : c.workerName),
    pay: (c: WorkContract) => t(`trabajo.salary.${c.period}`, { amount: euros(c.payCents) }),
    starts: (c: WorkContract) => date(`${c.startsOn}T12:00:00Z`),
  };
}

/** El contrato completo antes de firmar (TRA-26): firmar es un toque explícito, nunca automático. */
function SignSheet({
  contract,
  onDone,
  onClose,
}: {
  contract: WorkContract;
  onDone: () => void;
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
  return (
    <Sheet visible title={t('trabajo.deal.title')} onClose={onClose}>
      <View>
        <KeyValue label={t('trabajo.job')} value={contract.jobTitle} />
        <KeyValue label={t('trabajo.company')} value={contract.companyName} />
        <KeyValue label={t('trabajo.deal.pay')} value={texts.pay(contract)} />
        <KeyValue label={t('trabajo.agreement')} value={contract.agreement} />
        <KeyValue label={t('trabajo.deal.starts')} value={texts.starts(contract)} />
        {contract.totalCents === null ? null : (
          <KeyValue
            label={t('trabajo.deal.shift', { count: contract.hours ?? 0 })}
            value={euros(contract.totalCents)}
          />
        )}
      </View>
      {contract.terms ? <Text>{contract.terms}</Text> : null}
      <Text variant="bodySm" tone="inkMuted">
        {t('trabajo.deal.signText')}
      </Text>
      {sign.error ? <Text tone="danger">{sign.error}</Text> : null}
      <Button
        label={t('trabajo.deal.sign')}
        variant="primary"
        block
        loading={sign.busy}
        onPress={() => void sign.run()}
      />
    </Sheet>
  );
}

/** Valoración a la otra parte tras el trabajo (TRA-28). */
function RateSheet({
  contract,
  onDone,
  onClose,
}: {
  contract: WorkContract;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const texts = useContractTexts();
  const [stars, setStars] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const rate = useAction(async () => {
    await trabajoApi.rate(contract.id, { stars: stars!, comment });
    onDone();
  });
  return (
    <Sheet
      visible
      title={t('trabajo.rate.title', { name: texts.party(contract) })}
      onClose={onClose}
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('trabajo.rate.stars')}
        style={{ flexDirection: 'row', gap: space[2] }}
      >
        {STARS.map((value) => (
          <Chip
            key={value}
            label={String(value)}
            icon="estrella"
            selected={stars === value}
            onPress={() => setStars(value)}
          />
        ))}
      </View>
      <TextField
        label={t('trabajo.rate.comment')}
        help={t('trabajo.coverLetterHelp')}
        value={comment}
        onChangeText={setComment}
        maxLength={RATING_COMMENT_MAX}
        multiline
      />
      {rate.error ? <Text tone="danger">{rate.error}</Text> : null}
      <Button
        label={t('trabajo.rate.send')}
        block
        loading={rate.busy}
        onPress={stars ? () => void rate.run() : undefined}
      />
    </Sheet>
  );
}

function ContractCard({ contract, onChanged }: { contract: WorkContract; onChanged: () => void }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const texts = useContractTexts();
  const [sheet, setSheet] = useState<'sign' | 'rate' | 'pay' | null>(null);
  // La clave de la operación nace al abrir la hoja de pago y se repite en los reintentos.
  const key = useRef<string | null>(null);
  const pay = useAction(async () => {
    await trabajoApi.payShift(contract.id, { idempotencyKey: key.current! });
    haptic.success();
    setSheet(null);
    onChanged();
  });
  const done = () => {
    setSheet(null);
    onChanged();
  };
  const worker = contract.side === 'trabajador';
  const signed = Boolean(contract.workerSignedAt);
  const payable = !worker && signed && contract.totalCents !== null && !contract.paidAt;
  const state = contract.paidAt ? 'paid' : signed ? 'signed' : 'pending';
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading
          title={contract.jobTitle}
          subtitle={`${texts.party(contract)} · ${texts.starts(contract)}`}
          badge={t(`trabajo.deal.state.${state}`)}
          tone={state === 'pending' ? 'warning' : 'success'}
        />
        <Text>
          {contract.totalCents === null
            ? texts.pay(contract)
            : t('trabajo.deal.shiftTotal', {
                count: contract.hours ?? 0,
                amount: euros(contract.totalCents),
              })}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {worker && !signed ? (
            <Button
              label={t('trabajo.deal.review')}
              variant="solid"
              small
              accessibilityLabel={t('trabajo.deal.reviewFor', { title: contract.jobTitle })}
              onPress={() => setSheet('sign')}
            />
          ) : null}
          {payable ? (
            <Button
              label={t('trabajo.deal.payShift', { amount: euros(contract.totalCents!) })}
              variant="solid"
              small
              onPress={() => {
                key.current ??= randomUUID();
                setSheet('pay');
              }}
            />
          ) : null}
          {signed && contract.myRating === null ? (
            <Button
              label={t('trabajo.rate.action')}
              variant="secondary"
              small
              accessibilityLabel={t('trabajo.rate.title', { name: texts.party(contract) })}
              onPress={() => setSheet('rate')}
            />
          ) : null}
          {contract.myRating === null ? null : (
            <Badge
              label={t('trabajo.rate.mine', { count: contract.myRating, stars: contract.myRating })}
              icon="estrella"
            />
          )}
        </View>
      </View>
      {sheet === 'sign' ? (
        <SignSheet contract={contract} onDone={done} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'rate' ? (
        <RateSheet contract={contract} onDone={done} onClose={() => setSheet(null)} />
      ) : null}
      {payable ? (
        <PaymentSheet
          visible={sheet === 'pay'}
          title={t('trabajo.deal.payTitle')}
          amount={euros(contract.totalCents!)}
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

/** Contratos de una persona o de una empresa, con lo que toca hacer en cada uno (TRA-26 a 28). */
export function ContractList({
  contracts,
  onChanged,
}: {
  contracts: WorkContract[];
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  if (!contracts.length) return null;
  return (
    <ListSection title={t('trabajo.deal.list')}>
      <View style={{ gap: space[3] }}>
        {contracts.map((contract) => (
          <ContractCard key={contract.id} contract={contract} onChanged={onChanged} />
        ))}
      </View>
    </ListSection>
  );
}
