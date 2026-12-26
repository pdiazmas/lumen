import { eq, or } from 'drizzle-orm';
import { AttachmentService } from './attachments';
import { BackupService } from './backups';
import { CallService } from './calls';
import type { MessagingContext } from './context';
import { DeviceService } from './devices';
import { exportMessagingAccount } from './export';
import { MessageService } from './messages';
import { ReportService } from './reports';
import { devices, envelopes, reports } from './schema';

export * from './context';
export { MESSAGING_COPY } from './export';
export { MemoryBlobStore } from './memory-blobs';
export * as messagingSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `messaging`. */
export const MESSAGING_MIGRATIONS = `${__dirname}/../drizzle`;

export function createMessaging(ctx: MessagingContext) {
  const deviceService = new DeviceService(ctx);
  const backups = new BackupService(ctx);
  const attachments = new AttachmentService(ctx);
  const callService = new CallService(ctx);
  const messages = new MessageService(ctx, deviceService);
  return {
    devices: deviceService,
    messages,
    onBlocked: (a: string, b: string) => messages.dropBetween(a, b),
    backups,
    attachments,
    reports: new ReportService(ctx),
    calls: callService,
    /** Lo que se guarda de la cuenta, para la copia de sus datos (NUC-17). */
    exportAccount: (accountId: string) => exportMessagingAccount(ctx, accountId),
    /** Borra todo lo de una cuenta al borrarla (NUC-24): dispositivos, claves, sobres, adjuntos, copia y llamadas. */
    async purgeAccount(accountId: string): Promise<void> {
      await ctx.db.delete(envelopes).where(eq(envelopes.senderId, accountId));
      await ctx.db.delete(devices).where(eq(devices.accountId, accountId));
      await attachments.removeOf(accountId);
      await backups.remove(accountId);
      await callService.removeOf(accountId);
      // Las denuncias llevan mensajes en claro: no sobreviven a ninguna de las dos cuentas (SEG-18).
      await ctx.db
        .delete(reports)
        .where(or(eq(reports.reporterId, accountId), eq(reports.reportedId, accountId)));
    },
  };
}
export type Messaging = ReturnType<typeof createMessaging>;
