import type { CardDetails } from '@lumen/contracts';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';
import { CopyButton } from '@/shell/CopyButton';
import { Details } from './Details';

const PAN_GROUP = /(\d{4})(?=\d)/g;
/** Tiempo de sobra para copiarlos en una compra; después se tapan solos. */
const VISIBLE_MS = 60_000;

/**
 * Número, caducidad y CVV (BAN-03). Mientras se ven no se puede capturar la pantalla, y se tapan
 * al minuto o en cuanto la app deja de estar delante, para que no salgan en el selector de apps.
 */
export function CardSecrets({ details, onHide }: { details: CardDetails; onHide: () => void }) {
  const { t } = useTranslation();
  usePreventScreenCapture();
  const hide = useRef(onHide);
  hide.current = onHide;
  useEffect(() => {
    const timer = setTimeout(() => hide.current(), VISIBLE_MS);
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active') hide.current();
    });
    return () => {
      clearTimeout(timer);
      app.remove();
    };
  }, []);
  return (
    <>
      <Details
        rows={[
          { label: t('banco.cardNumber'), value: details.pan.replace(PAN_GROUP, '$1 ') },
          { label: t('banco.expiry'), value: details.expiry },
          { label: t('banco.cvv'), value: details.cvv },
        ]}
      />
      <CopyButton label={t('banco.copyCardNumber')} text={details.pan} />
    </>
  );
}
