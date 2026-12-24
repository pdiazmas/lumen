import {
  OtpStartRequestSchema,
  OtpVerifyRequestSchema,
  PasskeyLoginRequestSchema,
  RefreshRequestSchema,
  SecondFactorLoginRequestSchema,
  type AccessMethods,
  type AuthResult,
  type OtpStartResponse,
  type SessionTokens,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { z } from 'zod';
import { Public } from '../security/decorators';
import { byIp } from '../security/throttling';
import { ZodBody } from '../security/validation';
import { IDENTITY } from './tokens';

/**
 * Límite propio de las rutas de acceso, más estricto que el general (SEC-12). Cuenta siempre por
 * IP: estas rutas no tienen sesión, y contar por el token que venga dejaría saltarse el límite
 * mandando uno inventado distinto cada vez.
 */
export const AUTH_THROTTLE = { default: { limit: 10, ttl: 60_000, getTracker: byIp } };

/**
 * Renovar la sesión lo hace sola cada app abierta: detrás de una misma red (oficina, wifi
 * compartida) caben muchas, y un 429 aquí dejaría a todas sin sesión. Sigue contando por IP.
 */
const REFRESH_THROTTLE = { default: { limit: 120, ttl: 60_000, getTracker: byIp } };

/** Rutas públicas de acceso: todas son necesarias antes de tener sesión. */
@Public()
@Throttle(AUTH_THROTTLE)
@Controller('v1/auth')
export class AuthController {
  constructor(@Inject(IDENTITY) private readonly identity: Identity) {}

  @Get('methods')
  methods(): AccessMethods {
    return this.identity.otp.methods();
  }

  @Post('otp/start')
  @HttpCode(200)
  start(
    @ZodBody(OtpStartRequestSchema) body: z.infer<typeof OtpStartRequestSchema>,
  ): Promise<OtpStartResponse> {
    return this.identity.otp.start(body);
  }

  @Post('otp/verify')
  @HttpCode(200)
  verify(
    @ZodBody(OtpVerifyRequestSchema) body: z.infer<typeof OtpVerifyRequestSchema>,
  ): Promise<AuthResult> {
    return this.identity.access.verifyCode(body);
  }

  @Post('second-factor')
  @HttpCode(200)
  secondFactor(
    @ZodBody(SecondFactorLoginRequestSchema) body: z.infer<typeof SecondFactorLoginRequestSchema>,
  ): Promise<AuthResult> {
    return this.identity.access.completeSecondFactor(body.pendingId, body.password);
  }

  @Post('passkey/options')
  @HttpCode(200)
  passkeyOptions() {
    return this.identity.passkeys.loginOptions();
  }

  @Post('passkey/verify')
  @HttpCode(200)
  passkeyVerify(
    @ZodBody(PasskeyLoginRequestSchema) body: z.infer<typeof PasskeyLoginRequestSchema>,
  ): Promise<AuthResult> {
    return this.identity.access.signInWithPasskey(body.challengeId, body.response, body.device);
  }

  @Post('refresh')
  @Throttle(REFRESH_THROTTLE)
  @HttpCode(200)
  refresh(
    @ZodBody(RefreshRequestSchema) body: z.infer<typeof RefreshRequestSchema>,
  ): Promise<SessionTokens> {
    return this.identity.sessions.refresh(body.refreshToken);
  }
}
