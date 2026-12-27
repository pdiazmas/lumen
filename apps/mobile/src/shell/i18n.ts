import { createI18n, pickLanguage, type Language } from '@lumen/i18n';
import { getLocales } from 'expo-localization';
import { initReactI18next } from 'react-i18next';
import { Platform } from 'react-native';

export function deviceLanguage(): Language {
  return pickLanguage(getLocales().map((l) => l.languageTag));
}

export const i18n = createI18n(deviceLanguage());
void i18n.use(initReactI18next).init();

/** En la web, el lector de pantalla lee la página con la voz del idioma que declara el documento. */
function declareLanguage(language: string) {
  if (Platform.OS === 'web') document.documentElement.lang = language;
}
declareLanguage(i18n.language);
i18n.on('languageChanged', declareLanguage);
