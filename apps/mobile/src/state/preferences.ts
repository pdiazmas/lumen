import type { Language } from '@lumen/i18n';
import type { ThemePreference } from '@lumen/ui';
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
  /** Sonido de los avisos dentro de la app. */
  sounds: boolean;
  setSounds: (v: boolean) => void;
  /** Saldo de Banco tapado, también en Inicio, hasta que se vuelva a enseñar. */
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
  | 'sounds'
  | 'hideBalance'
  | 'accessibility'
>;

const stored = secureValue<Saved>('lumen.preferences');

const pick = (state: Preferences): Saved => ({
  theme: state.theme,
  language: state.language,
  systemTextSize: state.systemTextSize,
  dataSaver: state.dataSaver,
  comeBack: state.comeBack,
  sounds: state.sounds,
  hideBalance: state.hideBalance,
  accessibility: state.accessibility,
});

/**
 * Recupera las preferencias guardadas en el móvil al abrir la app y, desde entonces, guarda cada
 * cambio: el tema, el idioma y la accesibilidad elegidos siguen ahí la próxima vez.
 */
export async function restorePreferences(): Promise<void> {
  const saved = await stored.load().catch(() => null);
  if (saved) {
    usePreferences.setState({
      ...saved,
      accessibility: { ...usePreferences.getState().accessibility, ...saved.accessibility },
    });
    if (saved.language) void i18n.changeLanguage(saved.language);
  }
  usePreferences.subscribe((state) => void stored.save(pick(state)).catch(() => undefined));
}
