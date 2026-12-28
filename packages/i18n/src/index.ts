import i18next, { type PostProcessorModule, type i18n } from 'i18next';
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

/** Una fecha que empieza por el día 1 o el 11: «11 de gen. del 2027», «1 d’abril». */
const CATALAN_DATE =
  /^(?:1|11) (?:de |d[’']|gen|febr|març|abr|maig|juny|jul|ag|set|oct|nov|des)[\p{L}\d .,:’'\s]+$/u;
/** «el 11 de gener» se escribe «l’11 de gener». */
const ELIDED: Record<string, string> = { el: 'l’', del: 'de l’', al: 'a l’' };
const catalanDates: PostProcessorModule = {
  type: 'postProcessor',
  name: 'catalanDates',
  // Solo las fechas que se ponen en el texto: lo que ha escrito una persona se queda como está.
  process: (text: string, _key, options, { language }: { language: string }) =>
    language === 'ca'
      ? Object.values(options)
          .filter((value) => typeof value === 'string' && CATALAN_DATE.test(value))
          .reduce<string>(
            (said, date) =>
              said.replace(
                new RegExp(`\\b(el|del|al) (?=${date})`, 'gi'),
                (_, article: string) => ELIDED[article.toLowerCase()]!,
              ),
            text,
          )
      : text,
};

/** Crea una instancia aislada de i18next con los tres idiomas cargados. */
export function createI18n(lng: Language = defaultLanguage): i18n {
  const instance = i18next.createInstance();
  void instance.use(catalanDates).init({
    postProcess: catalanDates.name,
    lng,
    fallbackLng: defaultLanguage,
    resources,
    initAsync: false,
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return instance;
}
