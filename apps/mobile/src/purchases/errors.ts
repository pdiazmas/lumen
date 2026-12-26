import type { ErrorMessages } from '@/api/useAction';

/**
 * Pagar con la cuenta de Banco desde otro pilar: por qué no se puede y qué hacer. Cada pantalla pone
 * además lo que significa en ella un `CONFLICT`.
 */
export const PAYMENT_ERRORS: ErrorMessages = {
  INSUFFICIENT_FUNDS: 'purchase.noFunds',
  NOT_FOUND: 'purchase.needsAccount',
  FORBIDDEN: 'purchase.notAllowed',
  PILLAR_DISABLED: 'purchase.paused',
};
