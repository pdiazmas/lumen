import {
  LumenError,
  type ContractOffer,
  type ContractSide,
  type WorkContract,
  type WorkRating,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { CompanyService } from './companies';
import type { TrabajoContext } from './context';
import type { JobService } from './jobs';
import type { ProfileService } from './profiles';
import { applications, contracts, ratings } from './schema';

type ContractRow = typeof contracts.$inferSelect;

const CONTRACTS_SHOWN = 100;
const shiftTotal = (row: Pick<ContractRow, 'period' | 'hours' | 'payCents'>) =>
  row.period === 'hora' && row.hours ? row.hours * row.payCents : null;

/** Contrato digital, pago del turno por la Cartera y valoraciones mutuas (TRA-24, 26, 27, 28). */
export class ContractService {
  constructor(
    private readonly ctx: TrabajoContext,
    private readonly jobs: JobService,
    private readonly companies: CompanyService,
    private readonly profiles: ProfileService,
  ) {}

  private async views(side: ContractSide, rows: ContractRow[]): Promise<WorkContract[]> {
    if (!rows.length) return [];
    const [owners, mine] = await Promise.all([
      this.companies.rows([...new Set(rows.map((row) => row.companyId))]),
      this.ctx.db
        .select()
        .from(ratings)
        .where(
          and(
            inArray(
              ratings.contractId,
              rows.map((row) => row.id),
            ),
            eq(ratings.side, side),
          ),
        ),
    ]);
    const stars = new Map(mine.map((rating) => [rating.contractId, rating.stars]));
    return rows.map((row) => ({
      id: row.id,
      side,
      jobTitle: row.jobTitle,
      companyId: row.companyId,
      companyName: owners.get(row.companyId)!.name,
      workerName: row.workerName,
      payCents: row.payCents,
      period: row.period,
      agreement: row.agreement,
      hours: row.hours,
      totalCents: shiftTotal(row),
      startsOn: row.startsOn,
      terms: row.terms,
      companySignedAt: row.companySignedAt.toISOString(),
      workerSignedAt: row.workerSignedAt?.toISOString() ?? null,
      paidAt: row.paidAt?.toISOString() ?? null,
      myRating: stars.get(row.id) ?? null,
    }));
  }

  private async view(side: ContractSide, row: ContractRow): Promise<WorkContract> {
    const [contract] = await this.views(side, [row]);
    return contract!;
  }

  private async row(id: string): Promise<ContractRow> {
    const [row] = await this.ctx.db.select().from(contracts).where(eq(contracts.id, id));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** El contrato y desde qué lado lo toca la cuenta; para un tercero no existe. */
  private async mine(accountId: string, id: string): Promise<[ContractRow, ContractSide]> {
    const row = await this.row(id);
    if (row.workerId === accountId) return [row, 'trabajador'];
    try {
      await this.companies.assertManager(accountId, row.companyId);
    } catch {
      throw new LumenError('NOT_FOUND');
    }
    return [row, 'empresa'];
  }

  /**
   * La empresa envía el contrato a una persona finalista (TRA-26). Enviarlo es su firma. Las
   * condiciones salen de la oferta; un turno suelto necesita sus horas (TRA-24).
   */
  async offer(actorId: string, applicationId: string, input: ContractOffer): Promise<WorkContract> {
    const [application] = await this.ctx.db
      .select()
      .from(applications)
      .where(eq(applications.id, applicationId));
    if (!application) throw new LumenError('NOT_FOUND');
    const job = await this.jobs.row(application.jobId);
    await this.companies.assertManager(actorId, job.companyId);
    if (application.status !== 'finalista') throw new LumenError('CONFLICT');
    const shift = job.contract === 'turno';
    if (shift !== (input.hours !== null)) throw new LumenError('VALIDATION_FAILED');
    const worker = await this.profiles.get(application.candidateId);
    if (!worker) throw new LumenError('CONFLICT');
    const row: ContractRow = {
      id: uuidv7(),
      applicationId,
      jobId: job.id,
      companyId: job.companyId,
      workerId: application.candidateId,
      workerName: worker.name,
      jobTitle: job.title,
      payCents: job.salaryMinCents,
      period: job.salaryPeriod,
      agreement: job.agreement,
      hours: input.hours,
      startsOn: input.startsOn,
      terms: input.terms,
      companySignedBy: actorId,
      companySignedAt: this.ctx.clock.now(),
      workerSignedAt: null,
      paidAt: null,
      paymentId: null,
    };
    const inserted = await this.ctx.db
      .insert(contracts)
      .values(row)
      .onConflictDoNothing()
      .returning({ id: contracts.id });
    // Ya había contrato para esta candidatura: no se envía otro.
    if (!inserted.length) throw new LumenError('CONFLICT');
    await this.companies.log(job.companyId, actorId, 'contrato-enviado', job.title);
    return this.view('empresa', row);
  }

  async listMine(workerId: string, max = CONTRACTS_SHOWN): Promise<WorkContract[]> {
    const rows = await this.ctx.db
      .select()
      .from(contracts)
      .where(eq(contracts.workerId, workerId))
      .orderBy(desc(contracts.id))
      .limit(max);
    return this.views('trabajador', rows);
  }

  async ofCompany(actorId: string, companyId: string): Promise<WorkContract[]> {
    await this.companies.assertManager(actorId, companyId);
    const rows = await this.ctx.db
      .select()
      .from(contracts)
      .where(eq(contracts.companyId, companyId))
      .orderBy(desc(contracts.id))
      .limit(CONTRACTS_SHOWN);
    // Quien es del equipo y además tiene contrato con la empresa no gestiona el suyo: lo ve y lo
    // valora como persona contratada, en sus candidaturas.
    return this.views(
      'empresa',
      rows.filter((row) => row.workerId !== actorId),
    );
  }

  /** Firma de la persona contratada. Firmar dos veces deja la primera fecha. */
  async sign(workerId: string, id: string): Promise<WorkContract> {
    const row = await this.row(id);
    if (row.workerId !== workerId) throw new LumenError('NOT_FOUND');
    if (row.workerSignedAt) return this.view('trabajador', row);
    const workerSignedAt = this.ctx.clock.now();
    await this.ctx.db.update(contracts).set({ workerSignedAt }).where(eq(contracts.id, id));
    await this.companies.log(row.companyId, workerId, 'contrato-firmado', row.jobTitle);
    return this.view('trabajador', { ...row, workerSignedAt });
  }

  /**
   * Paga el turno a la cuenta LUMEN de quien lo hizo (TRA-27). El importe lo calcula el servidor:
   * horas por precio de la hora. Paga quien gestiona la empresa, desde su cuenta de Banco, y el
   * contrato hace de clave de la operación: no se paga dos veces.
   */
  async pay(actorId: string, id: string): Promise<WorkContract> {
    const row = await this.row(id);
    await this.companies.assertManager(actorId, row.companyId);
    if (row.paidAt) return this.view('empresa', row);
    const amountCents = shiftTotal(row);
    if (!amountCents || !row.workerSignedAt) throw new LumenError('CONFLICT');
    if (!this.ctx.wallet) throw new LumenError('PILLAR_DISABLED');
    // El turno se reserva antes de mover dinero: si dos gestores pagan a la vez, solo uno llega a
    // la Cartera (cada uno tendría su propia clave de operación y no se frenarían entre sí).
    const paidAt = this.ctx.clock.now();
    const unpaid = and(eq(contracts.id, id), isNull(contracts.paidAt));
    const claimed = await this.ctx.db
      .update(contracts)
      .set({ paidAt })
      .where(unpaid)
      .returning({ id: contracts.id });
    if (!claimed.length) return this.view('empresa', await this.row(id));
    const payment = await this.ctx.wallet
      .pay(actorId, {
        to: row.workerId,
        amountCents,
        concept: row.jobTitle.slice(0, 140),
        // La clave es el propio contrato: un reintento tras un fallo a medias repite el mismo
        // movimiento en la Cartera en vez de crear otro, venga con la clave que venga.
        idempotencyKey: id,
      })
      .catch(async (error: unknown) => {
        await this.ctx.db.update(contracts).set({ paidAt: null }).where(eq(contracts.id, id));
        throw error;
      });
    await this.ctx.db.update(contracts).set({ paymentId: payment.id }).where(eq(contracts.id, id));
    await this.companies.log(row.companyId, actorId, 'turno-pagado', row.jobTitle);
    return this.view('empresa', { ...row, paidAt, paymentId: payment.id });
  }

  /** Valoración a la otra parte (TRA-28): con el contrato firmado y una sola vez por lado. */
  async rate(accountId: string, id: string, input: WorkRating): Promise<WorkContract> {
    const [row, side] = await this.mine(accountId, id);
    if (!row.workerSignedAt) throw new LumenError('CONFLICT');
    const inserted = await this.ctx.db
      .insert(ratings)
      .values({ contractId: id, side, ...input, at: this.ctx.clock.now() })
      .onConflictDoNothing()
      .returning({ side: ratings.side });
    if (!inserted.length) throw new LumenError('CONFLICT');
    return this.view(side, row);
  }

  /** Baja de la cuenta: sus contratos quedan sin nombre; las valoraciones que puso se conservan sin autor. */
  async purge(accountId: string): Promise<void> {
    // Lo que escribió al valorar es suyo; las estrellas cuentan en la media de la empresa.
    const own = this.ctx.db
      .select({ id: contracts.id })
      .from(contracts)
      .where(eq(contracts.workerId, accountId));
    await this.ctx.db
      .update(ratings)
      .set({ comment: '' })
      .where(and(eq(ratings.side, 'trabajador'), inArray(ratings.contractId, own)));
    await this.ctx.db
      .update(contracts)
      .set({ workerName: '' })
      .where(eq(contracts.workerId, accountId));
    await this.ctx.db
      .update(contracts)
      .set({ companySignedBy: null })
      .where(eq(contracts.companySignedBy, accountId));
  }
}
