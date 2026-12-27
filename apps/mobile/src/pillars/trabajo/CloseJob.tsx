import type { JobCard } from '@lumen/contracts';
import { announce } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { trabajoApi } from './api';

/** Cerrar una oferta, con lo que implica (TRA-16). Después se puede reabrir. */
export function CloseJob({
  job,
  onDone,
  onClose,
}: {
  job: JobCard;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ConfirmSheet
      title={t('trabajo.closeJob', { title: job.title })}
      confirmLabel={t('trabajo.closeOffer')}
      text={t('trabajo.closeJobText')}
      onConfirm={async () => {
        await trabajoApi.closeJob(job.id);
        announce(t('trabajo.said.closed'));
        onDone();
      }}
      onClose={onClose}
    />
  );
}
