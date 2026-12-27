import { useTranslation } from 'react-i18next';
import { useFreshResource } from '@/center/fresh';
import { SummaryCard, SummaryLines } from '@/center/SummaryCard';
import { trabajoApi } from './api';
import { useSalary } from './texts';
import { pillarPhotos } from '@/shell/photos';

/**
 * Trabajo en Inicio (TRV-02): la candidatura que más ha avanzado; si no hay ninguna, la oferta
 * que mejor encaja. Si Trabajo no responde, Inicio sigue sin esta tarjeta.
 */
export default function TrabajoHomeSummary() {
  const { t } = useTranslation();
  const salary = useSalary();
  const applications = useFreshResource(trabajoApi.applications);
  const recommended = useFreshResource(trabajoApi.recommended);
  if (!applications.data) return null;
  const mine = applications.data.applications.filter((application) => !application.hired);
  const moving =
    mine.find(({ status }) => status === 'finalista') ??
    mine.find(({ status }) => status === 'en-proceso');
  const pick = recommended.data?.jobs[0];
  if (!moving && !pick) return null;
  const title = moving ? moving.job.title : pick!.title;
  const text = moving
    ? `${moving.job.company.name} · ${t(`trabajo.status.${moving.status}`)}`
    : `${pick!.company.name} · ${salary(pick!.salary)}`;
  return (
    <SummaryCard
      icon="trabajo"
      photo={pillarPhotos.trabajo}
      label={t('nav.trabajo')}
      href={
        moving
          ? '/trabajo/candidaturas'
          : { pathname: '/trabajo/oferta/[id]', params: { id: pick!.id } }
      }
      accessibilityLabel={`${title}. ${text}`}
    >
      <SummaryLines title={title} text={text} />
    </SummaryCard>
  );
}
