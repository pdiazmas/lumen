import {
  ageOn,
  LumenError,
  type IdentityVerifier,
  type VerificationChecks,
  type VerificationOutcome,
} from '@lumen/contracts';
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type { DiditConfig } from '../config';

const API = 'https://verification.didit.me/v3/session/';
const TIMEOUT_MS = 10_000;
/** Lo mínimo que admite: una verificación a medias deja de valer en una hora. */
const EXPIRES_SECONDS = 3600;
/** A dónde vuelve el navegador al acabar: abre la app. */
const CALLBACK = 'lumen://verificacion';

const SessionSchema = z.object({ session_id: z.uuid(), url: z.url() });

const FeatureSchema = z.object({
  status: z.string().nullish(),
  warnings: z.array(z.object({ risk: z.string() })).nullish(),
});
/** De todo lo que contesta solo se lee esto; el nombre, el número y las fotos se descartan. */
const DecisionSchema = z.object({
  status: z.string(),
  id_verifications: z
    .array(FeatureSchema.extend({ date_of_birth: z.string().nullish() }))
    .nullish(),
  liveness_checks: z.array(FeatureSchema).nullish(),
  face_matches: z.array(FeatureSchema.extend({ score: z.number().nullish() })).nullish(),
});
type Decision = z.infer<typeof DecisionSchema>;

const logger = new Logger('Verificación');

const passed = (features: { status?: string | null }[] | null | undefined) =>
  !!features?.length && features.every(({ status }) => status?.toLowerCase() === 'approved');

const risks = (decision: Decision) =>
  [
    ...(decision.id_verifications ?? []),
    ...(decision.liveness_checks ?? []),
    ...(decision.face_matches ?? []),
  ].flatMap(({ warnings }) => warnings?.map(({ risk }) => risk) ?? []);

/** Mayor de edad según el documento; `null` si no se ha podido leer la fecha. */
function isAdult(decision: Decision, today: Date): boolean | null {
  const birthDate = decision.id_verifications?.find((id) => id.date_of_birth)?.date_of_birth;
  if (!birthDate || !z.iso.date().safeParse(birthDate).success) return null;
  return ageOn(birthDate, today) >= 18;
}

/**
 * Verificación real con Didit (NUC-05, NUC-06, SEC-15): el documento y la cara se enseñan en su
 * página, nunca pasan por LUMEN, y aquí solo llega si es mayor de edad y el estado.
 */
export class DiditVerifier implements IdentityVerifier {
  constructor(
    private readonly config: DiditConfig,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async start(userRef: string): Promise<{ sessionId: string; url: string }> {
    const session = SessionSchema.parse(
      await this.call('', {
        method: 'POST',
        body: JSON.stringify({
          workflow_id: this.config.workflowId,
          vendor_data: userRef,
          callback: CALLBACK,
          callback_method: 'both',
          session_expiration_time: EXPIRES_SECONDS,
        }),
      }),
    );
    return { sessionId: session.session_id, url: session.url };
  }

  async result(sessionId: string): Promise<VerificationOutcome> {
    const decision = await this.decision(sessionId);
    const adult = isAdult(decision, this.now());
    switch (decision.status) {
      case 'Approved':
        // Sin fecha legible no se da por bueno ni por menor, que es definitivo: lo mira una persona.
        return adult === null
          ? { status: 'needs_review', isAdult: null }
          : { status: 'approved', isAdult: adult };
      case 'In Review':
        return { status: 'needs_review', isAdult: adult };
      case 'Declined':
        // Didit rechaza a un menor. Solo cuenta como tal si la cara es la del documento: con el de
        // otra persona, una sesión robada cerraría la cuenta para siempre.
        return adult === false && passed(decision.liveness_checks) && passed(decision.face_matches)
          ? { status: 'approved', isAdult: false }
          : { status: 'rejected', isAdult: null };
      case 'Expired':
      case 'Abandoned':
      case 'Kyc Expired':
        return { status: 'abandoned', isAdult: null };
      default:
        return { status: 'pending', isAdult: null };
    }
  }

  async checks(sessionId: string): Promise<VerificationChecks> {
    const decision = await this.decision(sessionId);
    const score = decision.face_matches?.[0]?.score ?? 0;
    return {
      documentAuthentic: passed(decision.id_verifications),
      adult: isAdult(decision, this.now()) === true,
      // Va de 0 a 100.
      faceMatch: Math.min(score / 100, 1),
      noDuplicates: !risks(decision).includes('POSSIBLE_DUPLICATED_USER'),
    };
  }

  private async decision(sessionId: string): Promise<Decision> {
    return DecisionSchema.parse(await this.call(`${encodeURIComponent(sessionId)}/decision/`));
  }

  /** Si falla, en el registro queda el código y nunca lo que contestó, que puede llevar datos. */
  private async call(path: string, init: RequestInit = {}): Promise<unknown> {
    const failed = (reason: string) => {
      logger.error(`Didit ${reason}`);
      return new LumenError('INTERNAL');
    };
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: { 'x-api-key': this.config.apiKey, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((error: Error) => {
      throw failed(`no responde: ${error.name}`);
    });
    if (!response.ok) throw failed(`ha contestado ${response.status}`);
    return response.json();
  }
}
