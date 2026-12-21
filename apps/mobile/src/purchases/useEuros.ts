import { useTranslation } from 'react-i18next';

/** Importes en euros con el formato del idioma de la app: «7,99 €». */
export function useEuros() {
  const { i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'EUR' });
  return (cents: number) => format.format(cents / 100);
}
