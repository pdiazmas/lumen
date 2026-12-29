import type {
  ContentClassifier,
  MediaClassifier,
  MessageSender,
  ModerationEnforcer,
  ModerationOrigin,
} from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type ModerationDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Clock {
  now(): Date;
}

/** Medidas sobre la cuenta entera: las aplica la identidad (regla global 2). */
export interface AccountModeration {
  restrict(accountId: string): Promise<void>;
  /** Con `fraud`, por un caso de estafa: su dinero lo mira antes soporte. */
  close(accountId: string, fraud: boolean): Promise<void>;
  /** Deshace `restrict` o `close` si una reclamación revoca la decisión. */
  reinstate(accountId: string): Promise<void>;
}

export interface ModerationContext {
  db: ModerationDb;
  clock: Clock;
  classifier: ContentClassifier;
  /** Sin él, las fotos y los vídeos solo se miran si alguien los denuncia. */
  mediaClassifier?: MediaClassifier;
  accounts: AccountModeration;
  /** La cuenta de un nombre de usuario, para los avisos que enlazan un perfil. */
  accountByUsername(username: string): Promise<string | null>;
  /** Dominios donde se sirve la web de LUMEN, para reconocer los enlaces copiados de ella. */
  webHosts?: readonly string[];
  /** Correo a quien avisa de contenido ilegal sin cuenta. */
  sender: MessageSender;
  /** Cada pilar activo (y el Núcleo) aporta cómo retirar y enseñar su contenido. */
  enforcers: Partial<Record<ModerationOrigin, ModerationEnforcer>>;
}
