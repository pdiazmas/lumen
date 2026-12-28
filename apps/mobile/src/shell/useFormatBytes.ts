import { useIntlLocale } from './useIntlLocale';

/** Símbolos de unidad, iguales en es, ca y en. Hermes no separa la unidad con `style: 'unit'`. */
const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/** Tamaño legible en el idioma de la app: «3,4 MB». */
export function useFormatBytes() {
  const locale = useIntlLocale();
  return (bytes: number) => {
    const exp = Math.min(
      Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)),
      UNITS.length - 1,
    );
    const amount = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
      bytes / 1024 ** exp,
    );
    return `${amount} ${UNITS[exp]}`;
  };
}
