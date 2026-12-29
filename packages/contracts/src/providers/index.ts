import type { Locale } from '../common';
import type { ModerationReason } from '../moderation';
import type { OpenedMedia } from '../storage';

/**
 * Interfaces de los proveedores externos (STACK.md). Mientras no se contrate ninguno,
 * cada interfaz tiene un adaptador falso en desarrollo y pruebas.
 */

export type VerificationStatus = 'pending' | 'approved' | 'rejected' | 'needs_review';

/** Lo que dice el proveedor. `pending`: sin terminar; `abandoned`: ya no se terminará. */
export interface VerificationOutcome {
  status: VerificationStatus | 'abandoned';
  isAdult: boolean | null;
}

export interface IdentityVerifier {
  /**
   * Inicia la verificación (documento + selfie) de un usuario (NUC-05). Con `url`, se hace en esa
   * página del proveedor; sin ella, es la simulada. Puede devolver una sin terminar de antes.
   */
  start(userRef: string): Promise<{ sessionId: string; url?: string }>;
  /** Resultado: solo devuelve si es mayor de edad y el estado, nunca el documento (NUC-06, SEC-15). */
  result(sessionId: string): Promise<VerificationOutcome>;
  /** Comprobaciones de una sesión en revisión manual, para el personal (TRV-22). */
  checks(sessionId: string): Promise<VerificationChecks>;
}

export interface VerificationChecks {
  documentAuthentic: boolean;
  adult: boolean;
  /** Parecido entre el selfie y la foto del documento, de 0 a 1. */
  faceMatch: number;
  noDuplicates: boolean;
}

export interface MessageSender {
  /** Canales que llegan de verdad a su destinatario. */
  readonly channels: readonly ('sms' | 'email')[];
  send(
    to: { channel: 'sms' | 'email'; address: string; language?: Locale },
    template: string,
    vars: Record<string, string>,
  ): Promise<void>;
}

/** Resultado de la revisión automática (TRV-07): motivos probables y confianza de 0 a 1. */
export interface Classification {
  reasons: ModerationReason[];
  score: number;
}

/**
 * Clasificador de contenido (CIT-21, CIT-22, TRV-07). Solo ve texto que el servidor ya conoce:
 * nunca mensajes cifrados (SEC-18).
 */
export interface ContentClassifier {
  classifyText(text: string): Promise<Classification>;
}

/** Lo mismo con una foto o un vídeo ya publicados; `null` si no sabe mirar ese tipo de archivo. */
export interface MediaClassifier {
  classifyMedia(media: OpenedMedia): Promise<Classification | null>;
}

export interface BankingProvider {
  /** `true` en el banco simulado: no hay dinero real y se pueden simular compras. */
  readonly sandbox: boolean;
  /** Abre la cuenta en la entidad socia, que es quien asigna el IBAN. */
  openAccount(userRef: string): Promise<{ accountRef: string; iban: string }>;
  transfer(input: {
    fromRef: string;
    toRef: string;
    amountCents: number;
    idempotencyKey: string;
  }): Promise<{ transferRef: string }>;
  /** Emite una tarjeta sobre la cuenta. El número completo se queda en la entidad. */
  issueCard(accountRef: string): Promise<{ cardRef: string; last4: string }>;
  /** Número completo y código de seguridad, para enseñarlos a su titular y no guardarlos. */
  cardSecrets(cardRef: string): Promise<{ pan: string; cvv: string }>;
}

/** Confirma en el servidor una compra hecha en la tienda (NUC-21, CIT-30). */
export interface StoreBilling {
  verifyPurchase(
    platform: 'ios' | 'android' | 'web',
    receipt: string,
  ): Promise<{ valid: boolean; productId: string | null }>;
}

export { FakeStoreBilling, confirmPurchase, simulatedReceipt } from './billing';
