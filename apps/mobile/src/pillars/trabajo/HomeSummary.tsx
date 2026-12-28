import { useTranslation } from 'react-i18next';
import { useFreshResource } from '@/center/fresh';
import { SummaryCard, SummaryLines } from '@/center/SummaryCard';
import { trabajoApi } from './api';
import { pillarPhotos } from '@/shell/photos';
import { isUpcoming, shiftOf, stateOf } from './contractState';
import { isPast, useSalary, useShiftHours, useWorkDayLabel } from './texts';
import { workToday } from './today';

/**
 * Trabajo en Inicio (TRV-02): el contrato por firmar, el turno de hoy o mañana o el que está por
 * cobrar; si no, la candidatura
 * que más ha avanzado, y si no hay ninguna, la oferta que mejor encaja. Si Trabajo no responde, Inicio
 * sigue sin esta tarjeta.
 */
export default function TrabajoHomeSummary() {
  const { t } = useTranslation();
  const salary = useSalary();
  const dayLabel = useWorkDayLabel();
  const shiftHours = useShiftHours();
  const applications = useFreshResource(trabajoApi.applications);
  const contracts = useFreshResource(trabajoApi.contracts);
  const recommended = useFreshResource(trabajoApi.recommended);
  if (!applications.data) return null;
  const mine = applications.data.applications.filter(
    // Lo de un turno que ya pasó no está en marcha.
    (application) => !application.hired && !isPast(application.job),
  );
  const moving =
    mine.find(({ status }) => status === 'finalista') ??
    mine.find(({ status }) => status === 'en-proceso');
  const pick = recommended.data?.jobs[0];
  const deals = contracts.data?.contracts ?? [];
  const deal =
    deals.find((contract) => stateOf(contract) === 'pending') ??
    deals.find((contract) => isUpcoming(contract) && contract.startsOn <= workToday(1)) ??
    deals.find((contract) => stateOf(contract) === 'awaiting');
  const dealState = deal && stateOf(deal);
  if (!deal && !moving && !pick) return null;
  const title = deal ? deal.jobTitle : moving ? moving.job.title : pick!.title;
  const shift = deal && shiftOf(deal);
  const text = deal
    ? [
        deal.companyName,
        dealState === 'signed' ? dayLabel(deal.startsOn) : t(`trabajo.deal.state.${dealState!}`),
        dealState === 'signed' && shift ? shiftHours(deal.startsOn, shift) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : moving
      ? `${moving.job.company.name} · ${t(`trabajo.status.${moving.status}`)}`
      : `${pick!.company.name} · ${salary(pick!.salary)}`;
  return (
    <SummaryCard
      icon="trabajo"
      photo={pillarPhotos.trabajo}
      label={t('nav.trabajo')}
      href={
        deal || moving
          ? '/trabajo/candidaturas'
          : { pathname: '/trabajo/oferta/[id]', params: { id: pick!.id } }
      }
      accessibilityLabel={`${title}. ${text}`}
    >
      <SummaryLines title={title} text={text} />
    </SummaryCard>
  );
}
