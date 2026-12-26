import type { Href } from 'expo-router';
import { onSignOut } from './session';
import { secureValue } from './secureValue';

/** Pasos del alta tras el usuario, en orden. */
const STEPS = ['/passkey', '/pilares', '/modos', '/consentimientos'] as const;
export type OnboardingStep = (typeof STEPS)[number];

const storage = secureValue<{ step: OnboardingStep }>('lumen.onboarding');

/** Apunta por dónde va el alta, para seguir ahí si se cierra la app. Si el llavero falla, no pasa nada. */
export const rememberStep = (step: OnboardingStep) => storage.save({ step }).catch(() => undefined);

export const finishOnboarding = () => storage.clear().catch(() => undefined);

/** Adónde va quien abre la app con la sesión abierta: al paso del alta que dejó a medias o a Inicio. */
export async function resumeAt(): Promise<Href> {
  const saved = await storage.load().catch(() => null);
  // Un paso de otra versión que ya no existe no lleva a ningún sitio.
  return STEPS.find((step) => step === saved?.step) ?? '/inicio';
}

onSignOut(() => void finishOnboarding());
