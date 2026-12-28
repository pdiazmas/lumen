import type { Job } from '@lumen/contracts';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { ListSection } from '@/shell/ListSection';
import { trabajoApi } from './api';
import { JobRows } from './JobRow';

const SHOWN = 3;

/** Ofertas del mismo sector y provincia: quien llega tarde a una no se queda en un callejón. */
export function SimilarJobs({ job: { id, category, province } }: { job: Job }) {
  const { t } = useTranslation();
  const { data } = useResource(
    useCallback(() => trabajoApi.jobs({ category, province }), [category, province]),
  );
  const similar = data?.jobs.filter((job) => job.id !== id && !job.applied).slice(0, SHOWN);
  if (!similar?.length) return null;
  return (
    <ListSection title={t('trabajo.similar')}>
      <JobRows jobs={similar} />
    </ListSection>
  );
}
