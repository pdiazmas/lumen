import type { SessionTokens } from '@lumen/contracts';
import { secureValue } from './secureValue';

/** Tokens de la sesión abierta en este dispositivo. */
export const tokenStorage = secureValue<SessionTokens>('lumen.session');

/** Recuperación de cuenta en curso: el identificador es secreto y solo lo tiene este dispositivo. */
export const recoveryStorage = secureValue<{ recoveryId: string }>('lumen.recovery');
