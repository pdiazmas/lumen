import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { eq, getTableName } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { MessagingContext } from './context';
import * as s from './schema';

/** Lo que el servidor guarda de los mensajes de una cuenta: nunca el contenido, que va cifrado. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  devices: [s.devices, s.devices.accountId],
  pendingMessages: [s.envelopes, s.envelopes.recipientId],
  undeliveredMessages: [s.envelopes, s.envelopes.senderId],
  backup: [s.backups, s.backups.accountId],
  attachments: [s.attachments, s.attachments.uploaderId],
  reports: [s.reports, s.reports.reporterId],
  calls: [s.calls, s.calls.hostId],
};

export const MESSAGING_COPY: CopyCoverage = {
  included: Object.values(OWN).map(([table]) => getTableName(table)),
  omitted: { one_time_keys: 'claves públicas al azar para abrir chats, de un solo uso' },
};

export const exportMessagingAccount = (ctx: MessagingContext, accountId: string) =>
  collectExport(OWN, ([table, owner]) => ctx.db.select().from(table).where(eq(owner, accountId)));
