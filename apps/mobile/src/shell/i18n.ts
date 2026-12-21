import { createI18n, pickLanguage, type Language } from '@lumen/i18n';
import { getLocales } from 'expo-localization';
import { initReactI18next } from 'react-i18next';

export function deviceLanguage(): Language {
  return pickLanguage(getLocales().map((l) => l.languageTag));
}

export const i18n = createI18n(deviceLanguage());
void i18n.use(initReactI18next).init();
