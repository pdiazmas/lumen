import type { WorkContract } from '@lumen/contracts';
import { Button, KeyValue, Sheet, StatusText, Text, announce } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { haptic } from '@/shell/haptics';
import { useFormatDate } from '@/shell/useFormatDate';
import { trabajoApi } from './api';
import { paidHours, shiftOf, stateOf, wayOut } from './contractState';
import { useShiftHours } from './texts';

export function useContractTexts() {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate();
  const moment = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const worker = (c: WorkContract) =>
    c.workerName || t(`trabajo.deal.${c.workerGone ? 'workerGone' : 'withdrew'}`);
  return {
    worker,
    /** Con quién es el contrato, visto desde mi lado. */
    party: (c: WorkContract) => (c.side === 'trabajador' ? c.companyName : worker(c)),
    pay: (c: WorkContract) => t(`trabajo.salary.${c.period}`, { amount: euros(c.payCents) }),
    day: (day: string) => date(`${day}T12:00:00Z`),
    starts: (c: WorkContract) => date(`${c.startsOn}T12:00:00Z`),
    signature: (at: string | null) => (at ? moment(at) : t('trabajo.deal.unsigned')),
  };
}

/**
 * El contrato completo (TRA-26). Se lee antes de firmar, que es un toque explícito, y se puede
 * volver a leer siempre. Abajo, cómo dejarlo sin efecto si aún se puede.
 */
export function ContractDetails({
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
  const shiftHours = useShiftHours();
  const sign = useAction(
    async () => {
      await trabajoApi.sign(contract.id);
      haptic.success();
      announce(t('trabajo.said.signed'));
      onDone();
    },
    // El texto general habla de inscribirse; aquí la oferta está en revisión y el contrato, en espera.
    { JOB_CLOSED: 'trabajo.errors.signPaused' },
  );
  const signing = stateOf(contract) === 'pending' && contract.side === 'trabajador';
  const out = wayOut(contract);
  const worker = texts.worker(contract);
  const shift = shiftOf(contract);
  return (
    <Sheet visible title={t('trabajo.deal.title')} onClose={onClose} busy={sign.busy}>
      <View>
        <KeyValue label={t('trabajo.job')} value={contract.jobTitle} />
        <KeyValue label={t('trabajo.company')} value={contract.companyName} />
        <KeyValue label={t('trabajo.deal.worker')} value={worker} />
        <KeyValue label={t('trabajo.deal.pay')} value={texts.pay(contract)} />
        <KeyValue label={t('trabajo.agreement')} value={contract.agreement} />
        {contract.jobContract ? (
          <KeyValue
            label={t('trabajo.contractLabel')}
            value={t(`trabajo.contract.${contract.jobContract}`)}
          />
        ) : null}
        <KeyValue label={t('trabajo.deal.starts')} value={texts.starts(contract)} />
        {contract.endsOn ? (
          <KeyValue label={t('trabajo.deal.ends')} value={texts.day(contract.endsOn)} />
        ) : null}
        {shift ? (
          <KeyValue label={t('trabajo.shift.when')} value={shiftHours(contract.startsOn, shift)} />
        ) : null}
        {shift?.place ? <KeyValue label={t('trabajo.shift.place')} value={shift.place} /> : null}
        {contract.totalCents === null ? null : (
          <KeyValue
            label={t('trabajo.deal.shift', { count: paidHours(contract) })}
            value={euros(contract.totalCents)}
          />
        )}
        <KeyValue
          label={t('trabajo.deal.companySigned')}
          value={texts.signature(contract.companySignedAt)}
        />
        <KeyValue
          label={t('trabajo.deal.workerSigned', { name: worker })}
          value={texts.signature(contract.workerSignedAt)}
          last={!contract.paidAt}
        />
        {contract.paidAt ? (
          <KeyValue
            label={t('trabajo.deal.paidOn')}
            value={texts.signature(contract.paidAt)}
            last
          />
        ) : null}
      </View>
      {contract.terms ? <Text>{contract.terms}</Text> : null}
      {signing ? (
        <>
          <Text variant="bodySm" tone="inkMuted">
            {t('trabajo.deal.signText')}
          </Text>
          <StatusText message={sign.error} />
          <Button
            label={t('trabajo.deal.sign')}
            variant="primary"
            block
            loading={sign.busy}
            onPress={() => void sign.run()}
          />
        </>
      ) : null}
      {out ? (
        <Button
          label={t(`trabajo.deal.out.${out}.action`)}
          variant="ghost"
          block
          onPress={sign.busy ? undefined : onCancel}
        />
      ) : null}
    </Sheet>
  );
}
