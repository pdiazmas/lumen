import { eq } from 'drizzle-orm';
import { BackupService } from './backups';
import type { MessagingContext } from './context';
import { DeviceService } from './devices';
import { MessageService } from './messages';
import { devices, envelopes } from './schema';

export * from './context';
export { MemoryBlobStore } from './memory-blobs';
export * as messagingSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `messaging`. */
export const MESSAGING_MIGRATIONS = `${__dirname}/../drizzle`;

export function createMessaging(ctx: MessagingContext) {
  const deviceService = new DeviceService(ctx);
  const backups = new BackupService(ctx);
  return {
    devices: deviceService,
    messages: new MessageService(ctx, deviceService),
    backups,
    /** Borra todo lo de una cuenta al borrarla (NUC-24): dispositivos, claves, sobres y copia. */
    async purgeAccount(accountId: string): Promise<void> {
      await ctx.db.delete(envelopes).where(eq(envelopes.senderId, accountId));
      await ctx.db.delete(devices).where(eq(devices.accountId, accountId));
      await backups.remove(accountId);
    },
  };
}
export type Messaging = ReturnType<typeof createMessaging>;
