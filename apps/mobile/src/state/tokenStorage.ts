import type { Account, SessionTokens } from '@lumen/contracts';
import { secureValue } from './secureValue';

/** Tokens de la sesión abierta en este dispositivo. */
export const tokenStorage = secureValue<SessionTokens>('lumen.session');

/** La cuenta de la sesión abierta, para abrir la app sin conexión. Se borra al cerrar sesión. */
export const accountStorage = secureValue<Account>('lumen.account');

/** Recuperación de cuenta en curso: el identificador es secreto y solo lo tiene este dispositivo. */
export const recoveryStorage = secureValue<{ recoveryId: string }>('lumen.recovery');
