import {
  CONSENT_PURPOSES,
  CONSENT_VERSIONS,
  type Consent,
  type ConsentPurpose,
  type ConsentRecord,
  type UpdateConsentsRequest,
} from '@lumen/contracts';
import { asc, eq } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { lockAccount } from './db';
import { consents } from './schema';

type Reader = Pick<IdentityContext['db'], 'select'>;

/**
 * Consentimientos versionados (NUC-23, NUC-24) y permisos de cruce entre modos (NUC-10).
 * Lo opcional vale «no» hasta que se acepta, y una respuesta a una versión antigua no cuenta.
 */
export class ConsentService {
  constructor(private readonly ctx: IdentityContext) {}

  async current(accountId: string, db: Reader = this.ctx.db): Promise<Consent[]> {
    const history = await this.history(accountId, db);
    return CONSENT_PURPOSES.map((purpose) => {
      const version = CONSENT_VERSIONS[purpose];
      const last = history.findLast((h) => h.purpose === purpose && h.version === version);
      return {
        purpose,
        version,
        granted: last?.granted ?? false,
        decidedAt: last?.decidedAt ?? null,
      };
    });
  }

  /** Guarda solo las respuestas que cambian algo; cada una queda con su fecha y versión. */
  async decide(accountId: string, req: UpdateConsentsRequest): Promise<Consent[]> {
    // Si una finalidad viene repetida, vale lo último que dice.
    const decisions = new Map(req.decisions.map((d) => [d.purpose, d.granted]));
    const decidedAt = this.ctx.clock.now();
    return this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      const rows = (await this.current(accountId, tx)).flatMap((prev) => {
        const granted = decisions.get(prev.purpose);
        if (granted === undefined || (prev.decidedAt !== null && prev.granted === granted))
          return [];
        const { purpose } = prev;
        return [{ accountId, purpose, granted, version: CONSENT_VERSIONS[purpose], decidedAt }];
      });
      if (rows.length) await tx.insert(consents).values(rows);
      return this.current(accountId, tx);
    });
  }

  async isGranted(accountId: string, purpose: ConsentPurpose): Promise<boolean> {
    const consent = (await this.current(accountId)).find((c) => c.purpose === purpose);
    return consent?.granted === true;
  }

  /** Todas las respuestas, de la más antigua a la más reciente. */
  async history(accountId: string, db: Reader = this.ctx.db): Promise<ConsentRecord[]> {
    const rows = await db
      .select()
      .from(consents)
      .where(eq(consents.accountId, accountId))
      .orderBy(asc(consents.id));
    return rows.map((r) => ({
      purpose: r.purpose,
      granted: r.granted,
      version: r.version,
      decidedAt: r.decidedAt.toISOString(),
    }));
  }
}
