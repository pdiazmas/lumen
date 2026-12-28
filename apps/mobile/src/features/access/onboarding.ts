import { router } from 'expo-router';
import { passkeysSupported } from '@/api/passkeys';
import { finishOnboarding, rememberStep, type OnboardingStep } from '@/state/onboarding';

/** Pasos del alta tras el código: usuario (con la passkey, si se puede), pilares, modos y permisos. */
export const ONBOARDING_STEPS = 4;

/** Tras elegir el usuario, la passkey solo se ofrece donde el dispositivo puede crearla (D-21). */
export const afterUsername = (): OnboardingStep => (passkeysSupported() ? '/passkey' : '/pilares');

/** Pasa al siguiente paso del alta y lo deja apuntado. */
export async function goToStep(step: OnboardingStep) {
  await rememberStep(step);
  router.replace(step);
}

export async function endOnboarding() {
  await finishOnboarding();
  router.replace('/inicio');
}
