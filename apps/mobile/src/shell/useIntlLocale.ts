import type { Language } from '@lumen/i18n';
import { useTranslation } from 'react-i18next';

/** Con «en» a secas, Intl escribe como en Estados Unidos («12/26/2026, 9:00 PM»); los textos son británicos. */
const LOCALES: Record<Language, string> = { es: 'es-ES', ca: 'ca-ES', en: 'en-GB' };

/** El idioma de la app tal como lo pide Intl para fechas, importes y números. */
export function useIntlLocale(): string {
  const { i18n } = useTranslation();
  return LOCALES[i18n.language as Language];
}
