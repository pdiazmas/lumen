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
import { consents } from './schema';

/**
 * Consentimientos versionados (NUC-23, NUC-24) y permisos de cruce entre modos (NUC-10).
 * Lo opcional vale «no» hasta que se acepta, y una respuesta a una versión antigua no cuenta.
 */
export class ConsentService {
  constructor(private readonly ctx: IdentityContext) {}

  async current(accountId: string): Promise<Consent[]> {
    const history = await this.history(accountId);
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
    const before = await this.current(accountId);
    const decidedAt = this.ctx.clock.now();
    const rows = req.decisions
      .filter((d) => {
        const prev = before.find((c) => c.purpose === d.purpose)!;
        return prev.decidedAt === null || prev.granted !== d.granted;
      })
      .map((d) => ({
        accountId,
        purpose: d.purpose,
        granted: d.granted,
        version: CONSENT_VERSIONS[d.purpose],
        decidedAt,
      }));
    if (rows.length) await this.ctx.db.insert(consents).values(rows);
    return this.current(accountId);
  }

  async isGranted(accountId: string, purpose: ConsentPurpose): Promise<boolean> {
    const consent = (await this.current(accountId)).find((c) => c.purpose === purpose);
    return consent?.granted === true;
  }

  /** Todas las respuestas, de la más antigua a la más reciente. */
  async history(accountId: string): Promise<ConsentRecord[]> {
    const rows = await this.ctx.db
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
