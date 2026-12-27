import type { ContractSide, RatingSummary } from '@lumen/contracts';
import {
  and,
  avg,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { TrabajoContext } from './context';
import { signed } from './contract-state';
import { contracts, ratings } from './schema';

/** Medias de las valoraciones mutuas (TRA-28): a la empresa la valora quien trabajó, y al revés. */
export class RatingService {
  constructor(private readonly ctx: TrabajoContext) {}

  private async summaries(
    column: typeof contracts.companyId | typeof contracts.workerId,
    ids: string[],
    ratedBy: ContractSide,
  ): Promise<Map<string, RatingSummary>> {
    if (!ids.length) return new Map();
    // Una voz por empresa y persona, la última: con muchos contratos entre dos no se fabrica una nota.
    const latest = this.ctx.db
      .selectDistinctOn([contracts.companyId, contracts.workerId], {
        id: sql<string>`${column}`.as('id'),
        stars: ratings.stars,
      })
      .from(ratings)
      .innerJoin(contracts, eq(contracts.id, ratings.contractId))
      // De un contrato sin efecto no hubo trabajo que valorar.
      .where(and(inArray(column, ids), eq(ratings.side, ratedBy), isNull(contracts.cancelledAt)))
      .orderBy(contracts.companyId, contracts.workerId, desc(ratings.at))
      .as('latest');
    const rows = await this.ctx.db
      .select({ id: latest.id, average: avg(latest.stars), total: count() })
      .from(latest)
      .groupBy(latest.id);
    return new Map(
      rows.map((row) => [
        row.id,
        { average: Math.round(Number(row.average) * 10) / 10, count: row.total },
      ]),
    );
  }

  ofCompanies(companyIds: string[]) {
    return this.summaries(contracts.companyId, companyIds, 'trabajador');
  }

  ofWorkers(workerIds: string[]) {
    return this.summaries(contracts.workerId, workerIds, 'empresa');
  }

  /** Cuántas veces ha trabajado ya cada persona en la empresa: contratos firmados que empezaron. */
  async workedAt(
    companyId: string,
    workerIds: string[],
    today: string,
  ): Promise<Map<string, number>> {
    if (!workerIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ id: contracts.workerId, total: count() })
      .from(contracts)
      .where(
        and(
          eq(contracts.companyId, companyId),
          inArray(contracts.workerId, workerIds),
          signed,
          lt(contracts.startsOn, today),
        ),
      )
      .groupBy(contracts.workerId);
    return new Map(rows.map((row) => [row.id, row.total]));
  }

  private async withContract(applicationIds: string[], live: SQL): Promise<Set<string>> {
    if (!applicationIds.length) return new Set();
    const rows = await this.ctx.db
      .select({ applicationId: contracts.applicationId })
      .from(contracts)
      .where(
        and(inArray(contracts.applicationId, applicationIds), isNull(contracts.cancelledAt), live),
      );
    return new Set(rows.map((row) => row.applicationId));
  }

  /** Candidaturas con contrato en pie, para no ofrecer enviarlo dos veces; el caducado no cuenta. */
  contracted(applicationIds: string[], today: string): Promise<Set<string>> {
    const inTime = or(isNotNull(contracts.workerSignedAt), gte(contracts.startsOn, today))!;
    return this.withContract(applicationIds, inTime);
  }

  /** Candidaturas cuyo contrato ya firmó la persona: están contratadas. */
  hired(applicationIds: string[]): Promise<Set<string>> {
    return this.withContract(applicationIds, isNotNull(contracts.workerSignedAt));
  }
}
