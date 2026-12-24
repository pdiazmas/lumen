import {
  CONTRACT_TERMS_MAX,
  ContractOfferSchema,
  type Applicant,
  type Job,
} from '@lumen/contracts';
import { Button, Sheet, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { dayFromToday, useDayLabel } from '@/shell/calendarDay';
import { isoDay, maskDay } from '@/shell/masks';
import { trabajoApi } from './api';

/** Con cuánta antelación se puede fijar el primer día: el mismo tope que el servidor. */
const START_MAX_DAYS = 366;

/**
 * Enviar el contrato a una persona finalista (TRA-26). El sueldo y el convenio salen de la oferta;
 * aquí solo se pone cuándo empieza (en un turno, el día de la oferta), las horas y lo que haya que
 * añadir. Enviarlo es firmarlo, así que antes se ve cuánto se va a pagar.
 */
export function ContractSheet({
  applicant,
  job,
  onDone,
  onClose,
}: {
  applicant: Applicant;
  job: Job;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const dayLabel = useDayLabel();
  const [typed, setTyped] = useState('');
  const [hours, setHours] = useState('');
  const [terms, setTerms] = useState('');
  const shift = job.contract === 'turno';
  const startsOn = job.shiftDate ?? isoDay(typed);
  const body = ContractOfferSchema.safeParse({
    startsOn,
    hours: shift ? Number(hours) : null,
    terms,
  });
  const outOfRange =
    !job.shiftDate &&
    typed.length === 10 &&
    (startsOn < dayFromToday(0) || startsOn > dayFromToday(START_MAX_DAYS));
  const send = useAction(async () => {
    if (!body.success) return;
    await trabajoApi.offerContract(applicant.id, body.data);
    onDone();
  });
  const count = shift && body.success ? (body.data.hours ?? 0) : 0;
  return (
    <Sheet
      visible
      title={t('trabajo.deal.sendTo', { name: applicant.profile.name })}
      onClose={onClose}
    >
      <Text tone="inkMuted">{t('trabajo.deal.sendText')}</Text>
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
          error={outOfRange ? t('trabajo.deal.startsError') : undefined}
        />
      )}
      {shift ? (
        <TextField
          label={t('trabajo.deal.hours')}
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
      <Button
        label={t('trabajo.deal.send')}
        variant="primary"
        block
        loading={send.busy}
        onPress={body.success && !outOfRange ? () => void send.run() : undefined}
      />
    </Sheet>
  );
}
