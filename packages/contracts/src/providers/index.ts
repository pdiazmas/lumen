/**
 * Interfaces de los proveedores externos (STACK.md). Mientras no se contrate ninguno,
 * cada interfaz tiene un adaptador falso en desarrollo y pruebas.
 */

export type VerificationStatus = 'pending' | 'approved' | 'rejected' | 'needs_review';

export interface IdentityVerifier {
  /** Inicia la verificación (documento + selfie) de un usuario (NUC-05). */
  start(userRef: string): Promise<{ sessionId: string }>;
  /** Resultado: solo devuelve si es mayor de edad y el estado, nunca el documento (NUC-06, SEC-15). */
  result(sessionId: string): Promise<{ status: VerificationStatus; isAdult: boolean | null }>;
}

export interface MessageSender {
  send(
    to: { channel: 'sms' | 'email'; address: string },
    template: string,
    vars: Record<string, string>,
  ): Promise<void>;
}

export interface PushSender {
  send(
    deviceToken: string,
    payload: { title: string; body: string; data?: Record<string, string> },
  ): Promise<void>;
}

export interface ContentClassifier {
  classifyText(text: string): Promise<{ offensive: boolean; score: number }>;
  classifyImage(bytes: Uint8Array): Promise<{ explicit: boolean; score: number }>;
}

export interface GeoProvider {
  geocode(address: string): Promise<{ lat: number; lng: number } | null>;
  /** Distancia aproximada en km, redondeada (CIT: nunca la ubicación exacta). */
  approxDistanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number;
}

export interface BankingProvider {
  openAccount(userRef: string): Promise<{ accountRef: string }>;
  transfer(input: {
    fromRef: string;
    toRef: string;
    amountCents: number;
    idempotencyKey: string;
  }): Promise<{ transferRef: string }>;
}

export interface StoreBilling {
  verifyPurchase(
    platform: 'ios' | 'android',
    receipt: string,
  ): Promise<{ valid: boolean; productId: string | null }>;
}
