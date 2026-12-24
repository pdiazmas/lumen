import {
  createSupport,
  SUPPORT_MIGRATIONS,
  supportSchema,
  type Support,
  type SupportDb,
} from '@lumen/support';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';

/** Soporte del Núcleo (TRV-08), si está configurado. */
export async function bootstrapSupport(config: AppConfig): Promise<{ support?: Support }> {
  if (!config.support) return {};
  const { db } = await openDatabase(config.support.databaseUrl, supportSchema, SUPPORT_MIGRATIONS);
  return {
    support: createSupport({ db: db as unknown as SupportDb, clock: { now: () => new Date() } }),
  };
}
