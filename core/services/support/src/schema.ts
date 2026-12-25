import type { Locale, SupportStatus, SupportTopic } from '@lumen/contracts';
import { index, pgSchema, serial, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Esquema del soporte: casos y su conversación con el equipo. No es un chat cifrado. */
export const support = pgSchema('support');

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const cases = support.table(
  'cases',
  {
    id: uuid('id').primaryKey(),
    /** Número corto para hablar del caso: S-<seq>. */
    seq: serial('seq').notNull(),
    /** Vacío si escribió sin entrar en su cuenta; entonces se le contesta a `contactEmail`. */
    accountId: uuid('account_id'),
    contactEmail: text('contact_email'),
    language: text('language').$type<Locale>(),
    topic: text('topic').$type<SupportTopic>().notNull(),
    subject: text('subject').notNull(),
    status: text('status').$type<SupportStatus>().notNull().default('abierto'),
    /** Último mensaje de la persona sin respuesta del equipo; `null` si le toca a la persona. */
    waitingSince: ts('waiting_since'),
    openedAt: ts('opened_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => [
    index('cases_account').on(t.accountId),
    index('cases_contact').on(t.contactEmail),
    index('cases_queue').on(t.status, t.waitingSince),
  ],
);

export const messages = support.table(
  'messages',
  {
    id: uuid('id').primaryKey(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    /** Vacío si escribe la persona; si no, quien contesta del equipo. */
    staffId: uuid('staff_id'),
    staffName: text('staff_name'),
    text: text('text').notNull(),
    sentAt: ts('sent_at').notNull(),
  },
  (t) => [index('messages_case').on(t.caseId, t.sentAt)],
);
