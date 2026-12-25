import type { Citas } from '@lumen/citas';
import type { MessageSender } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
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
  tienda?: Tienda;
  trabajo?: Trabajo;
}

const clock = { now: () => new Date() };

/** Moderación con lo que aporta cada módulo activo y, si se configura, el panel del personal. */
export async function bootstrapModeration(
  config: AppConfig,
  { identity, messaging, social, citas, tienda, trabajo }: Modules,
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
    accounts: identity.staff,
    accountByUsername: async (username) =>
      (await identity.directory.byUsername(username))?.accountId ?? null,
    webHosts: config.corsOrigins.flatMap((origin) => URL.parse(origin)?.host ?? []),
    sender,
    enforcers: {
      ...(messaging ? { nucleo: messaging.reports } : {}),
      ...(social ? { social: social.moderation } : {}),
      ...(citas ? { citas: citas.moderation } : {}),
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
