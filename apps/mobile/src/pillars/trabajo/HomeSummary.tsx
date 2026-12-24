import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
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
  const applications = useFocusedResource(trabajoApi.applications);
  const recommended = useFocusedResource(trabajoApi.recommended);
  if (!applications.data || !recommended.data) return null;
  const inPlay = applications.data.applications.filter((application) => !application.hired);
  const moving =
    inPlay.find((application) => application.status === 'finalista') ??
    inPlay.find((application) => application.status === 'en-proceso');
  const [pick] = recommended.data.jobs;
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
