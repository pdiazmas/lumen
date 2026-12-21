import i18next, { type i18n } from 'i18next';
import ca from './locales/ca.json';
import en from './locales/en.json';
import es from './locales/es.json';

export const languages = ['es', 'ca', 'en'] as const;
export type Language = (typeof languages)[number];
export const defaultLanguage: Language = 'es';
export const resources = {
  es: { translation: es },
  ca: { translation: ca },
  en: { translation: en },
} as const;

/** Elige el idioma de LUMEN a partir de las preferencias del dispositivo (castellano por defecto). */
export function pickLanguage(preferred: readonly string[] = []): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if ((languages as readonly string[]).includes(base!)) return base as Language;
  }
  return defaultLanguage;
}

/** Crea una instancia aislada de i18next con los tres idiomas cargados. */
export function createI18n(lng: Language = defaultLanguage): i18n {
  const instance = i18next.createInstance();
  void instance.init({
    lng,
    fallbackLng: defaultLanguage,
    resources,
    initAsync: false,
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return instance;
}

export type TranslationKeys = typeof es;
