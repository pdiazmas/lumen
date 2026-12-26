import { secureValue } from './secureValue';
import { onSignOut } from './session';

/** El selfie de reactivar que está mirando una persona: vale cuando lo apruebe, no hay que repetirlo. */
export const pendingSelfie = secureValue<{ sessionId: string }>('lumen.selfie');

onSignOut(() => void pendingSelfie.clear().catch(() => undefined));
