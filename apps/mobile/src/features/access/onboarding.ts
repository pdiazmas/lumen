import { passkeysSupported } from '@/api/passkeys';

/** Pasos del alta tras el código: usuario (con la passkey, si se puede), pilares, modos y permisos. */
export const ONBOARDING_STEPS = 4;

/** Tras elegir el usuario, la passkey solo se ofrece donde el dispositivo puede crearla (D-21). */
export const afterUsername = () => (passkeysSupported() ? '/passkey' : '/pilares');
