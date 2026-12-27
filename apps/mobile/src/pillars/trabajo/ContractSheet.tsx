import {
  CONTRACT_TERMS_MAX,
  ContractOfferSchema,
  SHIFT_HOURS_MAX,
  START_MAX_DAYS,
  type Applicant,
  type Job,
} from '@lumen/contracts';
import { Button, KeyValue, Sheet, Text, TextField, announce } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { isRealDay, isoDay, maskDay } from '@/shell/masks';
import { trabajoApi } from './api';
import { Lacking } from './Lacking';
import { useShiftHours, useWorkDayLabel } from './texts';
import { workToday } from './today';

/**
 * Enviar el contrato a una persona finalista (TRA-26). El sueldo y el convenio salen de la oferta;
 * aquí solo se pone cuándo empieza (en un turno, el día de la oferta), las horas y lo que haya que
 * añadir. Enviarlo es firmarlo, así que antes se ve cuánto se va a pagar.
 */
export function ContractSheet({
  visible,
  applicant,
  job,
  onDone,
  onClose,
}: {
  /** Cerrada, conserva las condiciones escritas. */
  visible: boolean;
  applicant: Applicant;
  job: Job;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const dayLabel = useWorkDayLabel();
  const shiftHours = useShiftHours();
  const [typed, setTyped] = useState('');
  const [typedEnd, setTypedEnd] = useState('');
  const [hours, setHours] = useState(job.shiftPlan ? String(job.shiftPlan.hours) : '');
  const [terms, setTerms] = useState('');
  const shift = job.contract === 'turno';
  const startsOn = job.shiftDate ?? isoDay(typed);
  const temporary = job.contract === 'temporal';
  const endsOn = temporary ? isoDay(typedEnd) : '';
  const endError =
    endsOn && !isRealDay(endsOn)
      ? t('trabajo.badDay')
      : endsOn && startsOn && endsOn < startsOn
        ? t('trabajo.deal.endsError')
        : undefined;
  const body = ContractOfferSchema.safeParse({
    startsOn,
    hours: shift ? Number(hours) : null,
    terms,
    ...(endsOn ? { endsOn } : {}),
  });
  const whole = !job.shiftDate && typed.length === 10;
  const outOfRange = whole && (startsOn < workToday() || startsOn > workToday(START_MAX_DAYS));
  const badHours = hours !== '' && !(Number(hours) >= 1 && Number(hours) <= SHIFT_HOURS_MAX);
  const send = useAction(
    async () => {
      if (!body.success) return;
      await trabajoApi.offerContract(applicant.id, body.data);
      announce(t('trabajo.deal.sent'));
      onDone();
    },
    { LIMIT_REACHED: 'trabajo.deal.sentTooOften' },
  );
  const count = shift && body.success ? (body.data.hours ?? 0) : 0;
  return (
    <Sheet
      visible={visible}
      busy={send.busy}
      title={t('trabajo.deal.sendTo', { name: applicant.profile.name })}
      onClose={onClose}
    >
      <Text tone="inkMuted">{t('trabajo.deal.sendText')}</Text>
      {/* La cifra que se firma: en una oferta con banda, su mínimo. */}
      <View>
        <KeyValue
          label={t('trabajo.deal.pay')}
          value={t(`trabajo.salary.${job.salary.period}`, { amount: euros(job.salary.minCents) })}
        />
        <KeyValue label={t('trabajo.agreement')} value={job.salary.agreement} />
        {job.shiftPlan && !badHours && hours ? (
          <KeyValue
            label={t('trabajo.shift.when')}
            value={shiftHours(startsOn, { ...job.shiftPlan, hours: Number(hours) })}
          />
        ) : null}
        {job.shiftPlan?.place ? (
          <KeyValue label={t('trabajo.shift.place')} value={job.shiftPlan.place} />
        ) : null}
      </View>
      {job.shiftDate ? (
        <Text>{t('trabajo.deal.shiftDay', { day: dayLabel(job.shiftDate) })}</Text>
      ) : (
        <TextField
          label={t('trabajo.deal.starts')}
          help={t('trabajo.deal.startsHelp')}
          value={typed}
          onChangeText={(text) => setTyped(maskDay(text))}
          keyboardType="number-pad"
          maxLength={10}
          error={
            whole && !isRealDay(startsOn)
              ? t('trabajo.badDay')
              : outOfRange
                ? t('trabajo.deal.startsError')
                : undefined
          }
        />
      )}
      {temporary ? (
        <TextField
          label={t('trabajo.deal.ends')}
          help={t('trabajo.deal.startsHelp')}
          value={typedEnd}
          onChangeText={(text) => setTypedEnd(maskDay(text))}
          keyboardType="number-pad"
          maxLength={10}
          error={endError}
        />
      ) : null}
      {shift ? (
        <TextField
          label={t('trabajo.deal.hours')}
          help={t('trabajo.deal.hoursHelp', { max: SHIFT_HOURS_MAX })}
          error={badHours ? t('trabajo.deal.hoursHelp', { max: SHIFT_HOURS_MAX }) : undefined}
          value={hours}
          onChangeText={setHours}
          keyboardType="number-pad"
          maxLength={2}
        />
      ) : null}
      <TextField
        label={t('trabajo.deal.terms')}
        help={t('common.optional')}
        value={terms}
        onChangeText={setTerms}
        maxLength={CONTRACT_TERMS_MAX}
        multiline
      />
      {count ? (
        <Text variant="titleMd">
          {t('trabajo.deal.shiftTotal', { count, amount: euros(count * job.salary.minCents) })}
        </Text>
      ) : null}
      {send.error ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {send.error}
        </Text>
      ) : null}
      <Lacking
        fields={[
          startsOn || whole ? '' : t('trabajo.deal.starts'),
          temporary && !endsOn ? t('trabajo.deal.ends') : '',
          shift && !hours ? t('trabajo.deal.hours') : '',
        ].filter(Boolean)}
      />
      <Button
        label={t('trabajo.deal.send')}
        variant="primary"
        block
        loading={send.busy}
        onPress={
          body.success && !outOfRange && !endError && (!temporary || endsOn)
            ? () => void send.run()
            : undefined
        }
      />
    </Sheet>
  );
}
