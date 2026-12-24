import { Button } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '@/shell/ErrorText';

/** Pie de una lista por páginas: pedir la siguiente y, si ha fallado, decirlo y volver a intentarlo. */
export function MorePages({
  next,
  moreFailed,
  more,
}: {
  next: string | null;
  moreFailed: boolean;
  more: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {moreFailed ? <ErrorText>{t('social.loadFailed')}</ErrorText> : null}
      {next ? (
        <Button
          label={t(moreFailed ? 'common.retry' : 'social.loadMore')}
          variant="ghost"
          onPress={more}
        />
      ) : null}
    </>
  );
}
