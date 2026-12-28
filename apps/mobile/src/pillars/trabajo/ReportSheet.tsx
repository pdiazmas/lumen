import { JOB_REPORT_REASONS, type JobReport, type JobReportReason } from '@lumen/contracts';
import { Button, EmptyState, Sheet, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { ReportReasons } from '@/shell/ReportReasons';

/** Denunciar una oferta o una empresa falsa, que discrimina o que pide dinero o datos (TRA-36). */
export function ReportSheet({
  title,
  onSend,
  onClose,
}: {
  title: string;
  onSend: (report: JobReport) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<JobReportReason | null>(null);
  const [sent, setSent] = useState(false);
  const report = useAction(async () => {
    await onSend({ reason: reason! });
    setSent(true);
  });
  return (
    <Sheet visible title={title} onClose={onClose} busy={report.busy}>
      {sent ? (
        <EmptyState
          icon="confirmar"
          title={t('trabajo.reported')}
          text={t('trabajo.reportedText')}
        />
      ) : (
        <>
          <ReportReasons<JobReportReason>
            value={reason}
            onChange={setReason}
            reasons={JOB_REPORT_REASONS}
            label={(item) => t(`trabajo.reason.${item}`)}
          />
          <StatusText message={report.error} />
          <Button
            label={t('trabajo.sendReport')}
            variant="solid"
            block
            loading={report.busy}
            onPress={reason ? () => void report.run() : undefined}
          />
        </>
      )}
    </Sheet>
  );
}
