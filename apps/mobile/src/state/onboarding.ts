import type { Href } from 'expo-router';
import { onSignOut } from './session';
import { secureValue } from './secureValue';

/** Pasos del alta tras el usuario, en orden. */
export type OnboardingStep = '/passkey' | '/pilares' | '/modos' | '/consentimientos';

const storage = secureValue<{ step: OnboardingStep }>('lumen.onboarding');

/** Apunta por dónde va el alta, para seguir ahí si se cierra la app. Si el llavero falla, no pasa nada. */
export const rememberStep = (step: OnboardingStep) => storage.save({ step }).catch(() => undefined);

export const finishOnboarding = () => storage.clear().catch(() => undefined);

/** Adónde va quien abre la app con la sesión abierta: al paso del alta que dejó a medias o a Inicio. */
export async function resumeAt(): Promise<Href> {
  const saved = await storage.load().catch(() => null);
  return saved?.step ?? '/inicio';
}

onSignOut(() => void finishOnboarding());
