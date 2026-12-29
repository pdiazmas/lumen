import { languages, type Language } from '@lumen/i18n';
import type { ThemePreference } from '@lumen/ui';
import { z } from 'zod';
import { create } from 'zustand';
import { i18n } from '@/shell/i18n';
import { secureValue } from './secureValue';

/** Opciones de accesibilidad (m-trv-accesibilidad, TRV-10). */
export interface Accessibility {
  highContrast: boolean;
  reduceMotion: boolean;
  boldText: boolean;
  /** Subtítulos en los vídeos de Social. */
  captions: boolean;
  /** Transcribir en el móvil las notas de voz al recibirlas. */
  autoTranscribe: boolean;
}

/** Preferencias de interfaz. No son datos sensibles; en la fase 1 se guardarán con la cuenta. */
interface Preferences {
  theme: ThemePreference;
  language: Language | null;
  systemTextSize: boolean;
  setTheme: (t: ThemePreference) => void;
  setLanguage: (l: Language) => void;
  setSystemTextSize: (v: boolean) => void;
  /** Ahorro de datos (NFR-18): los vídeos no empiezan solos ni se descargan hasta pulsarlos. */
  dataSaver: boolean;
  setDataSaver: (v: boolean) => void;
  /** Recordatorios para volver a la app si llevas un día sin abrirla. */
  comeBack: boolean;
  setComeBack: (v: boolean) => void;
  /** Ofrecer los avisos con la app cerrada mientras falte el permiso; false si se ha descartado. */
  offerNotices: boolean;
  setOfferNotices: (v: boolean) => void;
  /** Sonido de los avisos dentro de la app. */
  sounds: boolean;
  setSounds: (v: boolean) => void;
  /** Tapar el saldo de Banco en Inicio y en su portada. */
  hideBalance: boolean;
  setHideBalance: (v: boolean) => void;
  accessibility: Accessibility;
  setAccessibility: (key: keyof Accessibility, value: boolean) => void;
}

export const usePreferences = create<Preferences>((set) => ({
  theme: 'dark',
  language: null,
  systemTextSize: true,
  setTheme: (theme) => set({ theme }),
  setLanguage: (language) => {
    void i18n.changeLanguage(language);
    set({ language });
  },
  setSystemTextSize: (systemTextSize) => set({ systemTextSize }),
  dataSaver: false,
  setDataSaver: (dataSaver) => set({ dataSaver }),
  comeBack: true,
  setComeBack: (comeBack) => set({ comeBack }),
  offerNotices: true,
  setOfferNotices: (offerNotices) => set({ offerNotices }),
  sounds: true,
  setSounds: (sounds) => set({ sounds }),
  hideBalance: false,
  setHideBalance: (hideBalance) => set({ hideBalance }),
  accessibility: {
    highContrast: false,
    reduceMotion: false,
    boldText: false,
    captions: true,
    autoTranscribe: false,
  },
  setAccessibility: (key, value) =>
    set((s) => ({ accessibility: { ...s.accessibility, [key]: value } })),
}));

type Saved = Pick<
  Preferences,
  | 'theme'
  | 'language'
  | 'systemTextSize'
  | 'dataSaver'
  | 'comeBack'
  | 'offerNotices'
  | 'sounds'
  | 'hideBalance'
  | 'accessibility'
>;

const stored = secureValue<unknown>('lumen.preferences');

/** Lo guardado, campo a campo: uno que esta versión no conoce (un tema que ya no hay) no cuenta. */
const flag = z.boolean().optional().catch(undefined);
const SavedSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional().catch(undefined),
  language: z.enum(languages).nullish().catch(undefined),
  systemTextSize: flag,
  dataSaver: flag,
  comeBack: flag,
  offerNotices: flag,
  sounds: flag,
  hideBalance: flag,
  accessibility: z
    .object({
      highContrast: flag,
      reduceMotion: flag,
      boldText: flag,
      captions: flag,
      autoTranscribe: flag,
    })
    .optional()
    .catch(undefined),
});

/** Sin los campos que faltan: los que hay en la app se quedan como están. */
const present = <T extends object>(values: T) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));

const pick = (state: Preferences): Saved => ({
  theme: state.theme,
  language: state.language,
  systemTextSize: state.systemTextSize,
  dataSaver: state.dataSaver,
  comeBack: state.comeBack,
  offerNotices: state.offerNotices,
  sounds: state.sounds,
  hideBalance: state.hideBalance,
  accessibility: state.accessibility,
});

/**
 * Recupera las preferencias guardadas en el móvil al abrir la app y, desde entonces, guarda cada
 * cambio: el tema, el idioma y la accesibilidad elegidos siguen ahí la próxima vez.
 */
export async function restorePreferences(): Promise<void> {
  const { data: saved } = SavedSchema.safeParse(await stored.load().catch(() => null));
  if (saved) {
    usePreferences.setState((now) => ({
      ...present(saved),
      accessibility: { ...now.accessibility, ...present(saved.accessibility ?? {}) },
    }));
    if (saved.language) void i18n.changeLanguage(saved.language);
  }
  usePreferences.subscribe((state) => void stored.save(pick(state)).catch(() => undefined));
}
