import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { usePreferences } from '@/state/preferences';

const DOTS = '•••••';

/** Lo que tiene la persona, tapado o no según lo que eligió: vale en Banco, en Huchas y en Inicio. */
export function useBalance() {
  const { t } = useTranslation();
  const euros = useEuros();
  const hidden = usePreferences((state) => state.hideBalance);
  return {
    hidden,
    /** La cifra grande: con el saldo tapado, puntos (se leen con `spoken`). */
    shown: (cents: number) => (hidden ? DOTS : euros(cents)),
    /** Dentro de una frase o en voz alta: con el saldo tapado, «oculto». */
    spoken: (cents: number) => (hidden ? t('banco.hidden') : euros(cents)),
  };
}
