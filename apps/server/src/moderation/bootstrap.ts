import type { Citas } from '@lumen/citas';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import type { Messaging } from '@lumen/messaging';
import {
  createModeration,
  MODERATION_MIGRATIONS,
  moderationSchema,
  RuleClassifier,
  type Moderation,
  type ModerationDb,
} from '@lumen/moderation';
import type { Social } from '@lumen/social';
import {
  createStaff,
  deriveStaffKeys,
  STAFF_MIGRATIONS,
  staffSchema,
  type Staff,
  type StaffDb,
} from '@lumen/staff';
import type { Tienda } from '@lumen/tienda';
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
}

const clock = { now: () => new Date() };

/** Moderación con lo que aporta cada módulo activo y, si se configura, el panel del personal. */
export async function bootstrapModeration(
  config: AppConfig,
  { identity, messaging, social, citas, tienda }: Modules,
): Promise<ModerationRuntime> {
  if (!config.moderation || !identity) return {};
  const mod = await openDatabase(
    config.moderation.databaseUrl,
    moderationSchema,
    MODERATION_MIGRATIONS,
  );
  const moderation = createModeration({
    db: mod.db as unknown as ModerationDb,
    clock,
    classifier: new RuleClassifier(),
    accounts: identity.staff,
    enforcers: {
      ...(messaging ? { nucleo: messaging.reports } : {}),
      ...(social ? { social: social.moderation } : {}),
      ...(citas ? { citas: citas.moderation } : {}),
      ...(tienda ? { tienda: tienda.moderation } : {}),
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
  const { db, close } = await openDatabase(config.databaseUrl, staffSchema, STAFF_MIGRATIONS);
  const staff = createStaff({
    db: db as unknown as StaffDb,
    clock,
    keys: deriveStaffKeys(config.masterKey),
    webauthn: config.webauthn,
    dualControl: config.dualControl,
  });
  return { staff, close };
}
