import type { Job } from '@lumen/contracts';
import { SecurityAlert } from '@lumen/ui';
import { useTranslation } from 'react-i18next';

/** Por qué una oferta no se ve: la ha retirado LUMEN o está en revisión, y de qué se quejan. */
export function HiddenJob({ job }: { job: Job }) {
  const { t } = useTranslation();
  if (job.removed) {
    return (
      <SecurityAlert tone="danger" title={t('trabajo.removed')} text={t('trabajo.removedText')} />
    );
  }
  if (!job.underReview) return null;
  const reasons = job.reportedFor?.map((reason) => t(`trabajo.reason.${reason}`)).join(' · ');
  return (
    <SecurityAlert
      title={t('trabajo.underReview')}
      text={[t('trabajo.underReviewText'), reasons ? t('trabajo.reportedFor', { reasons }) : null]
        .filter(Boolean)
        .join(' ')}
    />
  );
}
