import type { MessageSender } from '@lumen/contracts';
import { createSupport, SUPPORT_MIGRATIONS, supportSchema, type Support } from '@lumen/support';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';

/** Soporte del Núcleo (TRV-08), si está configurado. */
export async function bootstrapSupport(
  config: AppConfig,
  sender?: MessageSender,
): Promise<{ support?: Support }> {
  if (!config.support || !sender) return {};
  const { db } = await openDatabase(config.support.databaseUrl, supportSchema, SUPPORT_MIGRATIONS);
  return {
    support: createSupport({ db, clock: { now: () => new Date() }, sender }),
  };
}
