import type { SocialReport } from '@lumen/contracts';
import { useTranslation } from 'react-i18next';
import { ReportSheet as Sheet } from '@/shell/ReportSheet';
import { controlsApi } from './api';

/** Denunciar una publicación, un comentario, una historia o una cuenta (SOC-24). */
export function ReportSheet({
  target,
  onClose,
}: {
  target: Pick<SocialReport, 'kind' | 'targetId'>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Sheet
      title={t(`social.report.${target.kind}`)}
      onSend={(reason) => controlsApi.report({ ...target, reason })}
      onClose={onClose}
    />
  );
}
