import { DynamicModule, Module, type Provider, type Type } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { FlagService } from '@lumen/flags';
import type { Identity } from '@lumen/identity';
import { LoggerModule } from 'nestjs-pino';
import { APP_CONFIG, type AppConfig } from './config';
import { FlagsController } from './flags/flags.controller';
import { HealthController } from './health/health.controller';
import { AccountController } from './identity/account.controller';
import { AuthController } from './identity/auth.controller';
import { DEV_OUTBOX, DevOutbox, DevOutboxController } from './identity/dev-outbox';
import { IDENTITY } from './identity/tokens';
import { PrivacyController } from './identity/privacy.controller';
import { RecoveryController } from './identity/recovery.controller';
import { SafetyController } from './identity/safety.controller';
import { VerificationController } from './identity/verification.controller';
import { SessionVerifier } from './identity/verifier';
import { AUTH_VERIFIER, AuthGuard, DenyAllVerifier, type AuthVerifier } from './security/auth';
import { AllExceptionsFilter } from './security/errors';
import { loggerParams } from './security/logging';
import { PillarGuard } from './security/pillar.guard';

export interface AppModuleOptions {
  config: AppConfig;
  verifier?: AuthVerifier;
  /** Módulo de identidad: añade las rutas de acceso y cuenta y verifica las sesiones. */
  identity?: Identity;
  /** Buzón falso de SMS y emails (solo desarrollo). */
  devOutbox?: DevOutbox;
  /** Controladores extra (pruebas). Los módulos de pilar se añaden en sus fases. */
  extraControllers?: Type[];
  extraProviders?: Provider[];
}

@Module({})
export class AppModule {
  static register({
    config,
    verifier,
    identity,
    devOutbox,
    extraControllers = [],
    extraProviders = [],
  }: AppModuleOptions): DynamicModule {
    const identityControllers = identity
      ? [
          AuthController,
          AccountController,
          VerificationController,
          PrivacyController,
          SafetyController,
          RecoveryController,
        ]
      : [];
    const identityProviders: Provider[] = identity
      ? [{ provide: IDENTITY, useValue: identity }]
      : [];
    const outboxEnabled = devOutbox !== undefined && config.env === 'development';
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot(loggerParams(config.logLevel, config.env === 'development')),
        ThrottlerModule.forRoot({
          throttlers: [{ ttl: 60_000, limit: config.rateLimitPerMinute }],
        }),
      ],
      controllers: [
        HealthController,
        FlagsController,
        ...identityControllers,
        ...(outboxEnabled ? [DevOutboxController] : []),
        ...extraControllers,
      ],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: FlagService, useValue: new FlagService(config.pillars) },
        {
          provide: AUTH_VERIFIER,
          useValue: verifier ?? (identity ? new SessionVerifier(identity) : new DenyAllVerifier()),
        },
        ...identityProviders,
        ...(outboxEnabled ? [{ provide: DEV_OUTBOX, useValue: devOutbox }] : []),
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
        // Orden: límite de peticiones → pilar apagado (404) → autenticación obligatoria.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: PillarGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        ...extraProviders,
      ],
    };
  }
}
