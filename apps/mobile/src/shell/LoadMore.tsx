import { Button, StatusText, announce } from '@lumen/ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { usePaged } from '@/api/usePaged';

export type Paged = Pick<ReturnType<typeof usePaged>, 'next' | 'moreFailed' | 'busy' | 'more'>;

/** El pie de una lista por páginas: pedir la siguiente y, si no ha llegado, decirlo. */
export function LoadMore({ next, moreFailed, busy, more }: Paged) {
  const { t } = useTranslation();
  // Pedir más no cambia el foco ni lo de arriba: sin decirlo, con lector de pantalla no se nota.
  const waiting = useRef(false);
  useEffect(() => {
    if (waiting.current && !busy && !moreFailed) announce(t('common.loadedMore'));
    if (!busy) waiting.current = false;
  }, [busy, moreFailed, t]);
  const ask = () => {
    waiting.current = true;
    more();
  };
  return (
    <>
      <StatusText message={moreFailed ? t('common.moreFailed') : null} />
      {next ? (
        <Button label={t('common.loadMore')} variant="ghost" loading={busy} onPress={ask} />
      ) : null}
    </>
  );
}
