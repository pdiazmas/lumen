import type { Citas } from '@lumen/citas';
import type { Comida } from '@lumen/comida';
import type { MessageSender, ModerationEnforcer } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import { NudityClassifier } from '@lumen/media';
import type { Messaging } from '@lumen/messaging';
import {
  createModeration,
  MODERATION_MIGRATIONS,
  moderationSchema,
  RuleClassifier,
  type Moderation,
} from '@lumen/moderation';
import type { Social } from '@lumen/social';
import {
  createStaff,
  deriveStaffKeys,
  STAFF_MIGRATIONS,
  staffSchema,
  type Staff,
} from '@lumen/staff';
import type { Tienda } from '@lumen/tienda';
import type { Trabajo } from '@lumen/trabajo';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';

export interface ModerationRuntime {
  moderation?: Moderation;
  staff?: Staff;
  close?: () => Promise<void>;
}

interface Modules {
  identity?: Identity;
  messaging?: Messaging;
  social?: Social;
  citas?: Citas;
  comida?: Comida;
  tienda?: Tienda;
  trabajo?: Trabajo;
}

const clock = { now: () => new Date() };

/** Las medidas sobre una cuenta entera, con lo que cada una arrastra en los pilares. */
export const accountMeasures = (
  identity: Identity,
  citas?: Citas,
  comida?: Comida,
  tienda?: Tienda,
) => ({
  // Sus reseñas dejan de contar en la nota de restaurantes y productos mientras dure la medida.
  restrict: async (id: string) => {
    await identity.staff.restrict(id);
    await comida?.reviews.setAuthorOut(id, true);
    await tienda?.reviews.setAuthorOut(id, true);
  },
  reinstate: async (id: string) => {
    await identity.staff.reinstate(id);
    await comida?.reviews.setAuthorOut(id, false);
    await tienda?.reviews.setAuthorOut(id, false);
  },
  close: async (id: string, fraud: boolean) => {
    await identity.staff.close(id, fraud);
    // Lo que tenía en marcha ya no lo puede atender ni recibir nadie: se anula y se devuelve.
    await comida?.cancelAccount(id);
    await tienda?.orders.cancelUnsent({ accountId: id });
    await comida?.reviews.setAuthorOut(id, true);
    await tienda?.reviews.setAuthorOut(id, true);
    // Sin poder entrar en Citas no puede dejar el plan que paga.
    await citas?.plans.change(id, { plan: 'gratis' });
  },
});

/**
 * Una cuenta se denuncia sin decir desde dónde: al equipo le llegan los mensajes adjuntos y, si está
 * en Social, lo que enseña su perfil, que es donde se suplanta o se insulta.
 */
export const withProfile = (
  chat: ModerationEnforcer,
  social?: ModerationEnforcer,
): ModerationEnforcer =>
  social
    ? {
        evidence: async (target, accountId, sourceIds) => {
          const [said, profile] = await Promise.all([
            chat.evidence(target, accountId, sourceIds),
            social.evidence('cuenta', accountId, []),
          ]);
          return { ...said, text: profile.text, mediaIds: profile.mediaIds };
        },
        openEvidence: (mediaId) => social.openEvidence!(mediaId),
      }
    : chat;

/** Moderación con lo que aporta cada módulo activo y, si se configura, el panel del personal. */
export async function bootstrapModeration(
  config: AppConfig,
  { identity, messaging, social, citas, comida, tienda, trabajo }: Modules,
  sender?: MessageSender,
): Promise<ModerationRuntime> {
  if (!config.moderation || !identity || !sender) return {};
  const mod = await openDatabase(
    config.moderation.databaseUrl,
    moderationSchema,
    MODERATION_MIGRATIONS,
  );
  const moderation = createModeration({
    db: mod.db,
    clock,
    classifier: new RuleClassifier(),
    ...(config.moderation.screenMedia && { mediaClassifier: new NudityClassifier() }),
    accounts: accountMeasures(identity, citas, comida, tienda),
    accountByUsername: (username) => identity.staff.idByUsername(username),
    webHosts: config.corsOrigins.flatMap((origin) => URL.parse(origin)?.host ?? []),
    sender,
    enforcers: {
      ...(messaging ? { nucleo: withProfile(messaging.reports, social?.moderation) } : {}),
      ...(social ? { social: social.moderation } : {}),
      ...(citas ? { citas: citas.moderation } : {}),
      ...(comida ? { comida: comida.moderation } : {}),
      ...(tienda ? { tienda: tienda.moderation } : {}),
      ...(trabajo ? { trabajo: trabajo.moderation } : {}),
    },
  });
  if (!config.staff) return { moderation, close: mod.close };
  const { staff, close } = await openStaff(config.staff);
  return {
    moderation,
    staff,
    close: async () => {
      await mod.close();
      await close();
    },
  };
}

/** Base y servicios del personal: los usa el servidor y el script de la primera invitación. */
export async function openStaff(
  config: NonNullable<AppConfig['staff']>,
): Promise<{ staff: Staff; close: () => Promise<void> }> {
  await initCrypto();
  const { db, close } = await openDatabase(config.databaseUrl, staffSchema, STAFF_MIGRATIONS, {
    variable: 'STAFF_MASTER_KEY',
    value: config.masterKey,
  });
  const staff = createStaff({
    db,
    clock,
    keys: deriveStaffKeys(config.masterKey),
    webauthn: config.webauthn,
    dualControl: config.dualControl,
  });
  return { staff, close };
}
