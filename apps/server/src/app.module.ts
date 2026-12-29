import { DynamicModule, Module, type Provider, type Type } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdultGuard } from './security/adult.guard';
import { ConfirmationGuard, RecentConfirmation } from './security/confirmation.guard';
import { AccountThrottlerGuard, RequestThrottlerGuard, throttlers } from './security/throttling';
import { FlagService } from '@lumen/flags';
import type { Identity } from '@lumen/identity';
import type { Messaging } from '@lumen/messaging';
import { LoggerModule } from 'nestjs-pino';
import { CENTER_SOURCES, CenterController, type PillarSource } from './center/center.controller';
import { APP_CONFIG, type AppConfig } from './config';
import { FlagsController } from './flags/flags.controller';
import { HealthController } from './health/health.controller';
import { AccountController } from './identity/account.controller';
import { AuthController } from './identity/auth.controller';
import { DirectoryController } from './identity/directory.controller';
import { DEV_OUTBOX, DevOutbox, DevOutboxController } from './identity/dev-outbox';
import {
  ACCOUNT_EXPORTERS,
  MODE_SOURCES,
  type ModeSources,
  ACCOUNT_PURGERS,
  ACCOUNT_SETTLERS,
  BLOCK_LISTENERS,
  IDENTITY,
  type AccountExporters,
  type AccountPurger,
  type BlockListener,
} from './identity/tokens';
import { PrivacyController } from './identity/privacy.controller';
import { AccountDeletion } from './identity/account-deletion';
import { RecoveryController } from './identity/recovery.controller';
import { PlusController } from './identity/plus.controller';
import { SafetyController } from './identity/safety.controller';
import { VerificationController } from './identity/verification.controller';
import { SessionVerifier } from './identity/verifier';
import { PushController } from './push/push.controller';
import { PushGate } from './push/push-gate';
import { TaskRunner } from './ops/tasks';
import { AUTH_VERIFIER, AuthGuard, DenyAllVerifier, type AuthVerifier } from './security/auth';
import { AllExceptionsFilter } from './security/errors';
import { loggerParams } from './security/logging';
import { PillarGuard } from './security/pillar.guard';
import { MessagingController } from './messaging/messaging.controller';
import { MESSAGING } from './messaging/tokens';
import { SocialDiscoveryController } from './social/discovery.controller';
import { SocialMediaController } from './social/media.controller';
import { SocialPostsController } from './social/posts.controller';
import { SocialEventsController } from './social/events.controller';
import { SocialSafetyController } from './social/safety.controller';
import { SocialController } from './social/social.controller';
import { SocialStoriesController } from './social/stories.controller';
import { REEL_ADS_FLAG, SocialAdsController } from './social/ads.controller';
import { SOCIAL } from './social/tokens';
import type { Social } from '@lumen/social';
import type { Citas } from '@lumen/citas';
import { CitasController } from './citas/citas.controller';
import { CitasDiscoveryController } from './citas/discovery.controller';
import { CitasSettingsController } from './citas/settings.controller';
import { CITAS } from './citas/tokens';
import type { Moderation } from '@lumen/moderation';
import type { Staff } from '@lumen/staff';
import { AdminAccess } from './admin/access';
import { AdminAccountsController } from './admin/accounts.controller';
import { AdminCasesController } from './admin/cases.controller';
import { AdminPlatformController } from './admin/platform.controller';
import { AdminSessionController } from './admin/session.controller';
import { StaffGuard } from './admin/staff.guard';
import { ReportForwarder } from './moderation/forwarder';
import { LumenTagResolver } from './social/lumen-tags';
import { ModerationController } from './moderation/moderation.controller';
import { MODERATION, STAFF, SUPPORT } from './moderation/tokens';
import type { Analytics } from '@lumen/analytics';
import type { Comida } from '@lumen/comida';
import type { Tienda } from '@lumen/tienda';
import type { Trabajo } from '@lumen/trabajo';
import type { Wallet } from '@lumen/wallet';
import type { Support } from '@lumen/support';
import { AnalyticsController } from './analytics/analytics.controller';
import { ANALYTICS } from './analytics/tokens';
import { BancoController } from './banco/banco.controller';
import { MovementOriginController } from './banco/origin.controller';
import { BancoExtrasController } from './banco/extras.controller';
import { BancoRecurringController } from './banco/recurring.controller';
import { BancoSafetyController } from './banco/safety.controller';
import { CardsController } from './banco/cards.controller';
import { PotsController } from './banco/pots.controller';
import { WALLET } from './banco/tokens';
import { ComidaController } from './comida/comida.controller';
import { ComidaHomeController } from './comida/home.controller';
import { ComidaOwnerController } from './comida/owner.controller';
import { COMIDA } from './comida/tokens';
import { TiendaSellerController } from './tienda/seller.controller';
import { TiendaController } from './tienda/tienda.controller';
import { TiendaCardsController } from './tienda/cards.controller';
import { TIENDA } from './tienda/tokens';
import { TRABAJO } from './trabajo/tokens';
import { TrabajoDocumentsController } from './trabajo/documents.controller';
import { TrabajoCompanyController, TrabajoController } from './trabajo/trabajo.controller';
import { AdminSupportController } from './admin/support.controller';
import { SupportContactController } from './support/contact.controller';
import { SupportController } from './support/support.controller';

export interface AppModuleOptions {
  config: AppConfig;
  verifier?: AuthVerifier;
  /** Módulo de identidad: añade las rutas de acceso y cuenta y verifica las sesiones. */
  identity?: Identity;
  /** Mensajería cifrada (necesita la identidad). */
  messaging?: Messaging;
  /** Pilar Social (necesita la identidad). */
  social?: Social;
  /** Pilar Citas (necesita la identidad). */
  citas?: Citas;
  /** Moderación del Núcleo (necesita la identidad). */
  moderation?: Moderation;
  /** Personal del panel interno (necesita la moderación). */
  staff?: Staff;
  /** Soporte del Núcleo (necesita la identidad). */
  support?: Support;
  /** Analítica de producto (necesita la identidad para el consentimiento). */
  analytics?: Analytics;
  /** Cartera del Núcleo con el banco simulado (necesita la identidad). */
  wallet?: Wallet;
  /** Pilar Comida (necesita la Cartera para cobrar). */
  comida?: Comida;
  /** Pilar Tienda (necesita la Cartera para cobrar). */
  tienda?: Tienda;
  /** Pilar Trabajo (necesita la identidad para la verificación de edad). */
  trabajo?: Trabajo;
  /** Buzón falso de SMS y emails (desarrollo y versión de prueba). */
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
    messaging,
    social,
    citas,
    moderation,
    staff,
    support,
    analytics,
    wallet,
    comida,
    tienda,
    trabajo,
    devOutbox,
    extraControllers = [],
    extraProviders = [],
  }: AppModuleOptions): DynamicModule {
    const flags = new FlagService(config.pillars, {
      [REEL_ADS_FLAG]: { enabled: config.reelAds },
    });
    const identityControllers = identity
      ? [
          AuthController,
          AccountController,
          VerificationController,
          PrivacyController,
          SafetyController,
          PushController,
          RecoveryController,
          DirectoryController,
          CenterController,
          PlusController,
        ]
      : [];
    // Dinero pendiente en la Tienda o en Comida y, al final, porque ya cierra la cuenta, dinero en
    // Banco (EST-45, RIN-02).
    const settlers: AccountPurger[] = [
      ...(tienda ? [(id: string) => tienda.assertSettled(id)] : []),
      ...(trabajo ? [(id: string) => trabajo.assertSettled(id)] : []),
      ...(comida ? [(id: string) => comida.assertSettled(id)] : []),
      ...(wallet ? [(id: string) => wallet.purgeAccount(id)] : []),
    ];
    // Lo que escribió a soporte sin entrar solo se sabe que es suyo por el correo.
    const emailOf = async (id: string) => (await identity?.staff.contact(id))?.email;
    const purgers: AccountPurger[] = [
      ...(messaging ? [(id: string) => messaging.purgeAccount(id)] : []),
      ...(social ? [(id: string) => social.purgeAccount(id)] : []),
      ...(citas ? [(id: string) => citas.purgeAccount(id)] : []),
      ...(support ? [async (id: string) => support.cases.purgeAccount(id, await emailOf(id))] : []),
      ...(moderation ? [(id: string) => moderation.retention.purgeAccount(id)] : []),
      ...(staff ? [(id: string) => staff.purgeAccount(id)] : []),
      ...(tienda ? [(id: string) => tienda.purgeAccount(id)] : []),
      ...(comida ? [(id: string) => comida.purgeAccount(id)] : []),
      ...(trabajo ? [(id: string) => trabajo.purgeAccount(id)] : []),
    ];
    const exporters: AccountExporters = {
      // Lo de los servicios comunes va con la cuenta: denuncias hechas y recibidas, y soporte.
      account: async (id: string) => ({
        ...(moderation ? { moderation: await moderation.mine.export(id) } : {}),
        ...(support ? { support: await support.cases.export(id, await emailOf(id)) } : {}),
        ...(messaging ? { messaging: await messaging.exportAccount(id) } : {}),
      }),
      ...(social ? { posts: (id: string) => social.exportAccount(id) } : {}),
      ...(citas ? { dating: (id: string) => citas.exportAccount(id) } : {}),
      ...(wallet ? { movements: (id: string) => wallet.exportAccount(id) } : {}),
      ...(comida ? { orders: (id: string) => comida.exportAccount(id) } : {}),
      ...(tienda ? { shop: (id: string) => tienda.exportAccount(id) } : {}),
      ...(trabajo ? { applications: (id: string) => trabajo.exportAccount(id) } : {}),
    };
    const modeSources: ModeSources = {
      ...(social ? { social: social.profiles.mode } : {}),
      ...(citas ? { dating: citas.profiles.mode } : {}),
    };
    const blockListeners: BlockListener[] = [social, citas, wallet, messaging].flatMap((pillar) =>
      pillar ? [(a: string, b: string) => pillar.onBlocked(a, b)] : [],
    );
    const centerSources: PillarSource[] = [
      ...(identity ? [{ pillar: null, source: identity.center }] : []),
      ...(social ? [{ pillar: 'social' as const, source: social.center }] : []),
      ...(citas ? [{ pillar: 'citas' as const, source: citas.center }] : []),
      ...(wallet
        ? [wallet.center, wallet.securityCenter].map((source) => ({
            pillar: 'banco' as const,
            source,
          }))
        : []),
      ...(trabajo ? [{ pillar: 'trabajo' as const, source: trabajo.center }] : []),
      ...(comida ? [{ pillar: 'comida' as const, source: comida.center }] : []),
      ...(tienda ? [{ pillar: 'tienda' as const, source: tienda.center }] : []),
      ...(moderation ? [{ pillar: null, source: moderation.center }] : []),
      ...(support ? [{ pillar: null, source: support.center }] : []),
    ];
    const supportReady = support && identity;
    const analyticsReady = analytics && identity;
    const moderationReady = moderation && identity;
    const adminControllers =
      moderationReady && staff
        ? [
            AdminSessionController,
            AdminCasesController,
            AdminAccountsController,
            AdminPlatformController,
            ...(supportReady ? [AdminSupportController] : []),
          ]
        : [];
    const moderationProviders: Provider[] = [
      ReportForwarder,
      LumenTagResolver,
      ...(moderationReady ? [{ provide: MODERATION, useValue: moderation }] : []),
      ...(supportReady ? [{ provide: SUPPORT, useValue: support }] : []),
      ...(analyticsReady ? [{ provide: ANALYTICS, useValue: analytics }] : []),
      ...(moderationReady && staff
        ? [{ provide: STAFF, useValue: staff }, AdminAccess, StaffGuard]
        : []),
    ];
    const identityProviders: Provider[] = identity
      ? [
          { provide: IDENTITY, useValue: identity },
          { provide: PushGate, useValue: new PushGate(config) },
          { provide: ACCOUNT_PURGERS, useValue: purgers },
          { provide: ACCOUNT_SETTLERS, useValue: settlers },
          AccountDeletion,
          { provide: ACCOUNT_EXPORTERS, useValue: exporters },
          { provide: MODE_SOURCES, useValue: modeSources },
          { provide: BLOCK_LISTENERS, useValue: blockListeners },
          { provide: CENTER_SOURCES, useValue: centerSources },
        ]
      : [];
    const messagingControllers = messaging ? [MessagingController] : [];
    const socialControllers = social
      ? [
          SocialController,
          SocialMediaController,
          SocialPostsController,
          SocialStoriesController,
          SocialDiscoveryController,
          SocialSafetyController,
          SocialEventsController,
          SocialAdsController,
        ]
      : [];
    const socialProviders: Provider[] = social ? [{ provide: SOCIAL, useValue: social }] : [];
    const citasProviders: Provider[] = citas ? [{ provide: CITAS, useValue: citas }] : [];
    const walletReady = wallet && identity;
    const bancoProviders: Provider[] = walletReady ? [{ provide: WALLET, useValue: wallet }] : [];
    const messagingProviders: Provider[] = messaging
      ? [{ provide: MESSAGING, useValue: messaging }]
      : [];
    const outboxEnabled = devOutbox !== undefined && config.devOutbox !== undefined;
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot(loggerParams(config.logLevel, config.env === 'development')),
        ThrottlerModule.forRoot({ throttlers: throttlers(config.rateLimitPerMinute) }),
      ],
      controllers: [
        HealthController,
        FlagsController,
        ...identityControllers,
        ...messagingControllers,
        ...socialControllers,
        ...(citas ? [CitasController, CitasDiscoveryController, CitasSettingsController] : []),
        ...(moderationReady ? [ModerationController] : []),
        ...(supportReady ? [SupportController, SupportContactController] : []),
        ...(analyticsReady ? [AnalyticsController] : []),
        ...(walletReady
          ? [
              BancoController,
              MovementOriginController,
              BancoExtrasController,
              BancoRecurringController,
              BancoSafetyController,
              PotsController,
              CardsController,
            ]
          : []),
        ...(comida && identity
          ? [ComidaController, ComidaHomeController, ComidaOwnerController]
          : []),
        ...(tienda && identity
          ? [TiendaController, TiendaSellerController, TiendaCardsController]
          : []),
        ...(trabajo && identity
          ? [TrabajoController, TrabajoCompanyController, TrabajoDocumentsController]
          : []),
        ...adminControllers,
        ...(outboxEnabled ? [DevOutboxController] : []),
        ...extraControllers,
      ],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: FlagService, useValue: flags },
        TaskRunner,
        {
          provide: AUTH_VERIFIER,
          useValue: verifier ?? (identity ? new SessionVerifier(identity) : new DenyAllVerifier()),
        },
        ...identityProviders,
        ...messagingProviders,
        ...socialProviders,
        ...citasProviders,
        ...bancoProviders,
        ...(comida ? [{ provide: COMIDA, useValue: comida }] : []),
        ...(tienda ? [{ provide: TIENDA, useValue: tienda }] : []),
        ...(trabajo ? [{ provide: TRABAJO, useValue: trabajo }] : []),
        ...moderationProviders,
        ...(outboxEnabled ? [{ provide: DEV_OUTBOX, useValue: devOutbox }] : []),
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
        // Orden: límite de peticiones → pilar apagado (404) → autenticación obligatoria → límite por cuenta.
        { provide: APP_GUARD, useClass: RequestThrottlerGuard },
        { provide: APP_GUARD, useClass: PillarGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        // Banco, Citas y Trabajo: edad verificada en cada petición (NUC-06).
        { provide: APP_GUARD, useClass: AdultGuard },
        // Acciones delicadas: identidad confirmada hace poco (EST-60).
        RecentConfirmation,
        { provide: APP_GUARD, useClass: ConfirmationGuard },
        // Los límites de cada ruta, otra vez por cuenta: no se reinician al renovar la sesión.
        { provide: APP_GUARD, useClass: AccountThrottlerGuard },
        ...extraProviders,
      ],
    };
  }
}
