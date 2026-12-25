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
import { otpChallenges } from './schema';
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

  async start(req: OtpStartRequest): Promise<OtpStartResponse> {
    // La app enseña las condiciones que lleva dentro: si son otras, no puede aceptar las de hoy.
    if (req.termsVersion && req.termsVersion !== CURRENT_TERMS_VERSION) {
      throw new LumenError('APP_OUTDATED');
    }
    const now = this.ctx.clock.now();
    const digest = contactDigest(this.ctx, req.contact);
    await this.assertBelowHourlyLimit(digest, now);

    const code = sixDigitCode();
    const id = randomToken(24);
    const expiresAt = addSeconds(now, OTP_TTL_SECONDS);
    await this.ctx.db.insert(otpChallenges).values({
      id,
      contactDigest: digest,
      channel: req.contact.channel,
      sealedDestination: seal(this.ctx.keys, 'otp.destination', req.contact.destination),
      codeDigest: digestOf(this.ctx.keys, `otp:${id}`, code),
      termsVersion: req.termsVersion ?? null,
      adultConfirmed: req.adultConfirmed === true,
      expiresAt,
      createdAt: now,
    });
    await this.deliver(req, id, code);
    return {
      challengeId: id,
      expiresAt: expiresAt.toISOString(),
      resendAfterSeconds: OTP_RESEND_SECONDS,
    };
  }

  /** Consume el reto si el código es correcto. Cada fallo cuenta; al quinto, el reto muere. */
  async verify(challengeId: string, code: string): Promise<VerifiedChallenge> {
    const now = this.ctx.clock.now();
    // El intento se cuenta antes de mirar el código, en una sola orden: probar muchos a la vez no
    // da más de cinco.
    const [challenge] = await this.ctx.db
      .update(otpChallenges)
      .set({ attempts: sql`${otpChallenges.attempts} + 1` })
      .where(
        and(
          eq(otpChallenges.id, challengeId),
          isNull(otpChallenges.consumedAt),
          lt(otpChallenges.attempts, OTP_MAX_ATTEMPTS),
        ),
      )
      .returning();
    if (!challenge) throw new LumenError('INVALID_CREDENTIALS');
    if (challenge.expiresAt <= now) throw new LumenError('CHALLENGE_EXPIRED');

    if (digestOf(this.ctx.keys, `otp:${challengeId}`, code) !== challenge.codeDigest)
      throw new LumenError('INVALID_CREDENTIALS');
    const consumed = await this.ctx.db
      .update(otpChallenges)
      .set({ consumedAt: now })
      .where(and(eq(otpChallenges.id, challengeId), isNull(otpChallenges.consumedAt)))
      .returning({ id: otpChallenges.id });
    if (consumed.length === 0) throw new LumenError('INVALID_CREDENTIALS');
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

  /** Si el mensaje no sale, el reto se borra: no gasta uno de los códigos de esa hora. */
  private async deliver({ contact, language }: OtpStartRequest, id: string, code: string) {
    try {
      await this.ctx.sender.send(
        {
          channel: contact.channel === 'phone' ? 'sms' : 'email',
          address: contact.destination,
          language,
        },
        'otp',
        { code, minutes: String(OTP_TTL_SECONDS / 60) },
      );
    } catch (error) {
      await this.ctx.db.delete(otpChallenges).where(eq(otpChallenges.id, id));
      throw error;
    }
  }

  private async assertBelowHourlyLimit(digest: string, now: Date) {
    const recent = await this.ctx.db
      .select({ createdAt: otpChallenges.createdAt })
      .from(otpChallenges)
      .where(
        and(
          eq(otpChallenges.contactDigest, digest),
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
