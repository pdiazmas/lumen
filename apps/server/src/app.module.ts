import { DynamicModule, Module, type Provider, type Type } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { FlagService } from '@lumen/flags';
import { LoggerModule } from 'nestjs-pino';
import { APP_CONFIG, type AppConfig } from './config';
import { FlagsController } from './flags/flags.controller';
import { HealthController } from './health/health.controller';
import { AUTH_VERIFIER, AuthGuard, DenyAllVerifier, type AuthVerifier } from './security/auth';
import { AllExceptionsFilter } from './security/errors';
import { loggerParams } from './security/logging';
import { PillarGuard } from './security/pillar.guard';

export interface AppModuleOptions {
  config: AppConfig;
  verifier?: AuthVerifier;
  /** Controladores extra (pruebas). Los módulos de pilar se añaden en sus fases. */
  extraControllers?: Type[];
  extraProviders?: Provider[];
}

@Module({})
export class AppModule {
  static register({
    config,
    verifier,
    extraControllers = [],
    extraProviders = [],
  }: AppModuleOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot(loggerParams(config.logLevel, config.env === 'development')),
        ThrottlerModule.forRoot({
          throttlers: [{ ttl: 60_000, limit: config.rateLimitPerMinute }],
        }),
      ],
      controllers: [HealthController, FlagsController, ...extraControllers],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: FlagService, useValue: new FlagService(config.pillars) },
        { provide: AUTH_VERIFIER, useValue: verifier ?? new DenyAllVerifier() },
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
