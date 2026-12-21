import type { IdentityVerifier, VerificationChecks, VerificationStatus } from '@lumen/contracts';
import { randomToken } from '@lumen/crypto';

export type FakeOutcome = 'approved' | 'rejected' | 'needs_review' | 'underage';

/**
 * Proveedor de verificación simulado para desarrollo y pruebas (coste cero). No recibe ningún
 * documento: devuelve el resultado configurado, como haría el proveedor real tras analizarlo.
 */
export class FakeIdentityVerifier implements IdentityVerifier {
  private readonly sessions = new Set<string>();

  constructor(public outcome: FakeOutcome = 'approved') {}

  async start(): Promise<{ sessionId: string }> {
    const sessionId = `fake_${randomToken(16)}`;
    this.sessions.add(sessionId);
    return { sessionId };
  }

  async result(
    sessionId: string,
  ): Promise<{ status: VerificationStatus; isAdult: boolean | null }> {
    if (!this.sessions.has(sessionId)) return { status: 'rejected', isAdult: null };
    if (this.outcome === 'underage') return { status: 'approved', isAdult: false };
    return { status: this.outcome, isAdult: this.outcome === 'approved' ? true : null };
  }

  /** En revisión, el parecido facial queda por debajo del umbral (d-adm-kyc: 71 %). */
  async checks(): Promise<VerificationChecks> {
    const review = this.outcome === 'needs_review';
    return {
      documentAuthentic: true,
      adult: this.outcome !== 'underage',
      faceMatch: review ? 0.71 : 0.98,
      noDuplicates: true,
    };
  }
}
