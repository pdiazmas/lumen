import {
  CURRENT_TERMS_VERSION,
  LumenError,
  type AccessMethods,
  type Destination,
  type OtpStartRequest,
  type OtpStartResponse,
} from '@lumen/contracts';
import { randomBytes, randomToken } from '@lumen/crypto';
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { addSeconds, type IdentityContext } from './context';
import type { IdentityTx } from './db';
import { otpChallenges, type OtpPurpose } from './schema';
import { digestOf, seal, unseal } from './sealing';

export const OTP_TTL_SECONDS = 600;
export const OTP_RESEND_SECONDS = 45;
export const OTP_MAX_ATTEMPTS = 5;
/** Códigos por destino y hora, contra el bombardeo de SMS y la fuerza bruta (SEC-12). */
export const OTP_MAX_PER_HOUR = 5;

export interface VerifiedChallenge {
  contact: Destination;
  contactDigest: string;
  termsVersion: string | null;
  adultConfirmed: boolean;
}

const HOUR_SECONDS = 3600;

export const contactDigest = (ctx: IdentityContext, contact: Destination) =>
  digestOf(ctx.keys, `contact:${contact.channel}`, contact.destination);

/** Código de seis cifras sin sesgo de módulo. */
function sixDigitCode(): string {
  const bytes = randomBytes(4);
  const n = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
  return String(n % 1_000_000).padStart(6, '0');
}

export class OtpService {
  constructor(private readonly ctx: IdentityContext) {}

  methods(): AccessMethods {
    return {
      channels: this.ctx.sender.channels.map((channel) => (channel === 'sms' ? 'phone' : channel)),
    };
  }

  /** `purpose` ata el código a lo que se pidió: el de entrar no confirma una acción, ni al revés. */
  async start(req: OtpStartRequest, purpose: OtpPurpose = 'login'): Promise<OtpStartResponse> {
    // La app enseña las condiciones que lleva dentro: si son otras, no puede aceptar las de hoy.
    if (req.termsVersion && req.termsVersion !== CURRENT_TERMS_VERSION) {
      throw new LumenError('APP_OUTDATED');
    }
    const now = this.ctx.clock.now();
    const digest = contactDigest(this.ctx, req.contact);
    const reviewerCode = this.reviewerCode(req.contact);
    const code = reviewerCode ?? sixDigitCode();
    const id = randomToken(24);
    const expiresAt = addSeconds(now, OTP_TTL_SECONDS);
    const row = {
      id,
      purpose,
      contactDigest: digest,
      channel: req.contact.channel,
      sealedDestination: seal(this.ctx.keys, 'otp.destination', req.contact.destination),
      codeDigest: digestOf(this.ctx.keys, `otp:${id}`, code),
      termsVersion: req.termsVersion ?? null,
      adultConfirmed: req.adultConfirmed === true,
      expiresAt,
      createdAt: now,
    };
    // Contar y apuntar van juntos y de uno en uno por contacto: pedir muchos a la vez no pasa del
    // límite.
    await this.ctx.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${digest}, 0))`);
      await this.assertBelowHourlyLimit(tx, digest, purpose, now);
      await tx.insert(otpChallenges).values(row);
    });
    if (!reviewerCode) await this.deliver(req, purpose, id, code);
    return {
      challengeId: id,
      expiresAt: expiresAt.toISOString(),
      resendAfterSeconds: OTP_RESEND_SECONDS,
    };
  }

  /** Consume el reto si el código es correcto. Cada fallo cuenta; al quinto, el reto muere. */
  async verify(challengeId: string, code: string, purpose: OtpPurpose): Promise<VerifiedChallenge> {
    const now = this.ctx.clock.now();
    // El intento se cuenta antes de mirar el código, en una sola orden: probar muchos a la vez no
    // da más de cinco.
    const [challenge] = await this.ctx.db
      .update(otpChallenges)
      .set({ attempts: sql`${otpChallenges.attempts} + 1` })
      .where(
        and(
          eq(otpChallenges.id, challengeId),
          eq(otpChallenges.purpose, purpose),
          isNull(otpChallenges.consumedAt),
          lt(otpChallenges.attempts, OTP_MAX_ATTEMPTS),
        ),
      )
      .returning();
    // Gastado, agotado o inexistente: ya no hay código que valga y hay que pedir otro.
    if (!challenge) throw new LumenError('CHALLENGE_EXPIRED');
    if (challenge.expiresAt <= now) throw new LumenError('CHALLENGE_EXPIRED');

    if (digestOf(this.ctx.keys, `otp:${challengeId}`, code) !== challenge.codeDigest)
      throw new LumenError('INVALID_CREDENTIALS');
    const consumed = await this.ctx.db
      .update(otpChallenges)
      .set({ consumedAt: now })
      .where(and(eq(otpChallenges.id, challengeId), isNull(otpChallenges.consumedAt)))
      .returning({ id: otpChallenges.id });
    if (consumed.length === 0) throw new LumenError('CHALLENGE_EXPIRED');
    return {
      contact: {
        channel: challenge.channel,
        destination: unseal(this.ctx.keys, 'otp.destination', challenge.sealedDestination),
      } as Destination,
      contactDigest: challenge.contactDigest,
      termsVersion: challenge.termsVersion,
      adultConfirmed: challenge.adultConfirmed,
    };
  }

  /** El código fijo de quien revisa la app; con los mismos límites de intentos que los demás. */
  private reviewerCode({ channel, destination }: Destination): string | undefined {
    const { reviewer } = this.ctx;
    return channel === 'email' && destination === reviewer?.email ? reviewer.code : undefined;
  }

  /** Si el mensaje no sale, el reto se borra: no gasta uno de los códigos de esa hora. */
  private async deliver(
    { contact, language }: OtpStartRequest,
    purpose: OtpPurpose,
    id: string,
    code: string,
  ) {
    try {
      await this.ctx.sender.send(
        {
          channel: contact.channel === 'phone' ? 'sms' : 'email',
          address: contact.destination,
          language,
        },
        purpose === 'login' ? 'otp' : `otp_${purpose}`,
        { code, minutes: String(OTP_TTL_SECONDS / 60) },
      );
    } catch (error) {
      await this.ctx.db.delete(otpChallenges).where(eq(otpChallenges.id, id));
      throw error;
    }
  }

  /**
   * Cada finalidad lleva su cuenta y los códigos ya usados no suman: que otra persona pida códigos
   * a tu contacto no te impide confirmar desde tu sesión, ni entrar varias veces te bloquea.
   */
  private async assertBelowHourlyLimit(
    tx: IdentityTx,
    digest: string,
    purpose: OtpPurpose,
    now: Date,
  ) {
    const recent = await tx
      .select({ createdAt: otpChallenges.createdAt })
      .from(otpChallenges)
      .where(
        and(
          eq(otpChallenges.contactDigest, digest),
          eq(otpChallenges.purpose, purpose),
          isNull(otpChallenges.consumedAt),
          gt(otpChallenges.createdAt, addSeconds(now, -HOUR_SECONDS)),
        ),
      )
      .orderBy(desc(otpChallenges.createdAt))
      .limit(OTP_MAX_PER_HOUR);
    // Cabe otro cuando el más antiguo de los últimos cumple una hora.
    const oldest = recent[OTP_MAX_PER_HOUR - 1];
    if (!oldest) return;
    const passed = (now.getTime() - oldest.createdAt.getTime()) / 1000;
    const wait = Math.ceil(HOUR_SECONDS - passed);
    throw new LumenError('RATE_LIMITED', undefined, undefined, wait);
  }
}
