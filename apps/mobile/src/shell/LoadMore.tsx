import { Button, StatusText } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import type { usePaged } from '@/api/usePaged';

type Paged = Pick<ReturnType<typeof usePaged>, 'next' | 'moreFailed' | 'busy' | 'more'>;

/** El pie de una lista por páginas: pedir la siguiente y, si no ha llegado, decirlo. */
export function LoadMore({ next, moreFailed, busy, more }: Paged) {
  const { t } = useTranslation();
  return (
    <>
      <StatusText message={moreFailed ? t('common.moreFailed') : null} />
      {next ? (
        <Button label={t('common.loadMore')} variant="ghost" loading={busy} onPress={more} />
      ) : null}
    </>
  );
}
