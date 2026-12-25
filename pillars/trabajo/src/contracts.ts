import {
  LumenError,
  type ContractOffer,
  type ContractSide,
  type WorkContract,
  type WorkRating,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { unsigned, type CompanyService } from './companies';
import { exclusively, type TrabajoContext } from './context';
import { assertLegitimate } from './fraud';
import type { JobService } from './jobs';
import { workDay } from './localtime';
import type { ProfileService } from './profiles';
import { applications, contracts, ratings } from './schema';

type ContractRow = typeof contracts.$inferSelect;

const CONTRACTS_SHOWN = 100;
/** Con cuánta antelación se puede firmar un contrato que no es de un turno suelto. */
const START_MAX_DAYS = 366;
/** Lo que se deja a un pago en curso antes de preguntar a la Cartera si llegó a hacerse. */
const PAYMENT_GRACE_MS = 2 * 60_000;
/** Lo que espera algo de alguien va antes que lo ya cerrado, para que nunca se quede fuera. */
const openFirst = sql`case
  when ${contracts.cancelledAt} is not null then 2
  when ${contracts.workerSignedAt} is null then 0
  when ${contracts.period} = 'hora' and ${contracts.paidAt} is null then 0
  else 1 end`;
const startError = { path: 'startsOn', message: 'Fuera de plazo.' };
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
      ...(row.cancelledAt
        ? { cancelled: { at: row.cancelledAt.toISOString(), by: row.cancelledBy ?? 'empresa' } }
        : {}),
      ...(row.paymentBy && !row.paidAt ? { paying: true as const } : {}),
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
    if (!(await this.companies.manages(accountId, row.companyId))) {
      throw new LumenError('NOT_FOUND');
    }
    await this.companies.assertManager(accountId, row.companyId);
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
    // Nadie se contrata a sí mismo: la otra parte tiene que ser otra persona.
    if (application.candidateId === actorId) throw new LumenError('FORBIDDEN');
    if (application.status !== 'finalista') throw new LumenError('CONFLICT');
    // Retirada por denuncias: no se cierra ningún contrato hasta que LUMEN la revise.
    if (job.hiddenAt) throw new LumenError('JOB_CLOSED');
    const shift = job.contract === 'turno';
    if (shift !== (input.hours !== null)) throw new LumenError('VALIDATION_FAILED');
    this.assertStart(input.startsOn, job.shiftDay);
    assertLegitimate(input.terms);
    const worker = await this.profiles.get(application.candidateId);
    if (!worker) throw new LumenError('CONFLICT');
    if (await this.ctx.identity.isBlockedBetween(actorId, application.candidateId)) {
      throw new LumenError('CONFLICT');
    }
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
      paymentBy: null,
      paymentStartedAt: null,
      paidAt: null,
      paymentId: null,
      cancelledAt: null,
      cancelledBy: null,
    };
    await exclusively(this.ctx, `contract:${job.id}:${row.workerId}`, async (tx) => {
      // Uno vivo por oferta y persona, aunque se haya retirado y vuelto a inscribir.
      const [live] = await tx
        .select({ id: contracts.id })
        .from(contracts)
        .where(
          and(
            eq(contracts.jobId, job.id),
            eq(contracts.workerId, row.workerId),
            isNull(contracts.cancelledAt),
          ),
        )
        .limit(1);
      if (live) throw new LumenError('CONFLICT');
      // La candidatura se bloquea y se vuelve a mirar: podría haberse retirado mientras tanto.
      const [current] = await tx
        .select({ status: applications.status })
        .from(applications)
        .where(eq(applications.id, applicationId))
        .for('update');
      if (current?.status !== 'finalista') throw new LumenError('CONFLICT');
      await tx.insert(contracts).values(row);
      await this.companies.log(job.companyId, actorId, 'contrato-enviado', job.title, { db: tx });
    });
    return this.view('empresa', row);
  }

  /** Un turno empieza el día de la oferta; lo demás, de hoy a un año. */
  private assertStart(startsOn: string, shiftDay: string | null): void {
    const now = this.ctx.clock.now();
    const valid = shiftDay
      ? startsOn === shiftDay
      : startsOn >= workDay(now) && startsOn <= workDay(now, START_MAX_DAYS);
    if (!valid) throw new LumenError('VALIDATION_FAILED', undefined, [startError]);
  }

  /** Los contratos de una persona; con `limit` a `null`, todos (copia de datos). */
  async listMine(
    workerId: string,
    limit: number | null = CONTRACTS_SHOWN,
  ): Promise<WorkContract[]> {
    const query = this.ctx.db
      .select()
      .from(contracts)
      .where(eq(contracts.workerId, workerId))
      .orderBy(openFirst, desc(contracts.id));
    const rows = await (limit === null ? query : query.limit(limit));
    return this.views('trabajador', rows);
  }

  async ofCompany(actorId: string, companyId: string): Promise<WorkContract[]> {
    await this.companies.assertManager(actorId, companyId);
    const rows = await this.ctx.db
      .select()
      .from(contracts)
      // Quien es del equipo y además tiene contrato con la empresa no gestiona el suyo: lo ve y lo
      // valora como persona contratada, en sus candidaturas.
      .where(and(eq(contracts.companyId, companyId), ne(contracts.workerId, actorId)))
      .orderBy(openFirst, desc(contracts.id))
      .limit(CONTRACTS_SHOWN);
    return this.views('empresa', rows);
  }

  /** Firma de la persona contratada. Firmar dos veces deja la primera fecha. */
  async sign(workerId: string, id: string): Promise<WorkContract> {
    const row = await this.row(id);
    if (row.workerId !== workerId) throw new LumenError('NOT_FOUND');
    if (row.workerSignedAt) return this.view('trabajador', row);
    const [signed] = await this.ctx.db
      .update(contracts)
      .set({ workerSignedAt: this.ctx.clock.now() })
      .where(and(eq(contracts.id, id), unsigned))
      .returning();
    if (!signed) {
      // Alguien llegó antes: si fue otra firma mía, vale; si se anuló, ya no se puede.
      const current = await this.row(id);
      if (current.cancelledAt) throw new LumenError('CONFLICT');
      return this.view('trabajador', current);
    }
    await this.companies.log(row.companyId, null, 'contrato-firmado', row.jobTitle);
    return this.view('trabajador', signed);
  }

  /**
   * Un contrato sin firmar se puede dejar sin efecto: la persona lo rechaza o la empresa lo anula
   * (TRA-26). Firmado, ya obliga a las dos partes y no se toca desde aquí.
   */
  async cancel(accountId: string, id: string): Promise<WorkContract> {
    const [row, side] = await this.mine(accountId, id);
    if (row.cancelledAt) return this.view(side, row);
    const [cancelled] = await this.ctx.db
      .update(contracts)
      .set({ cancelledAt: this.ctx.clock.now(), cancelledBy: side })
      .where(and(eq(contracts.id, id), unsigned))
      .returning();
    if (!cancelled) throw new LumenError('CONFLICT');
    await (side === 'empresa'
      ? this.companies.log(row.companyId, accountId, 'contrato-anulado', row.jobTitle)
      : this.companies.log(row.companyId, null, 'contrato-rechazado', row.jobTitle));
    return this.view(side, cancelled);
  }

  /**
   * Paga el turno a la cuenta LUMEN de quien lo hizo (TRA-27). El importe lo calcula el servidor:
   * horas por precio de la hora. Paga quien gestiona la empresa, desde su cuenta de Banco, a partir
   * del día del turno. Primero se reserva y solo consta pagado cuando la Cartera lo confirma.
   */
  async pay(actorId: string, id: string): Promise<WorkContract> {
    const row = await this.row(id);
    await this.companies.assertManager(actorId, row.companyId);
    if (row.paidAt) return this.view('empresa', row);
    const amountCents = shiftTotal(row);
    const now = this.ctx.clock.now();
    if (!amountCents || !row.workerSignedAt || row.startsOn > workDay(now)) {
      throw new LumenError('CONFLICT');
    }
    if (!this.ctx.wallet) throw new LumenError('PILLAR_DISABLED');
    // Lo que otra persona del equipo dejó a medias se aclara antes de empezar otro pago.
    if (row.paymentBy && row.paymentBy !== actorId) await this.settle(row);
    // La clave de la Cartera es de cada pagador: dos gestores a la vez no se frenarían entre sí, así
    // que solo uno reserva el turno. El mismo puede repetir: es el mismo movimiento.
    const [claimed] = await this.ctx.db
      .update(contracts)
      .set({ paymentBy: actorId, paymentStartedAt: now })
      .where(
        and(
          eq(contracts.id, id),
          isNull(contracts.paidAt),
          or(isNull(contracts.paymentBy), eq(contracts.paymentBy, actorId)),
        ),
      )
      .returning({ id: contracts.id });
    if (!claimed) {
      const current = await this.row(id);
      if (current.paidAt) return this.view('empresa', current);
      throw new LumenError('PAYMENT_PENDING');
    }
    const payment = await this.ctx.wallet
      .pay(actorId, {
        to: row.workerId,
        amountCents,
        concept: row.jobTitle.slice(0, 140),
        idempotencyKey: id,
      })
      .catch(async (error: unknown) => {
        // La Cartera ha dicho que no: el turno vuelve a estar libre. Cualquier otro fallo no dice si
        // el dinero se movió, y la reserva se queda hasta que `settlePayments` lo compruebe.
        if (!(error instanceof LumenError) || error.code === 'INTERNAL') throw error;
        // Un intento anterior pudo pagar sin que llegara la respuesta: ese «no» es solo del reintento.
        const done = await this.ctx.wallet!.findPayment(actorId, id);
        if (done) return done;
        await this.release(id, now);
        throw error.code === 'NOT_FOUND' ? new LumenError('PAYEE_UNAVAILABLE') : error;
      });
    await this.confirm(row, actorId, payment.id);
    return this.view('empresa', await this.row(id));
  }

  /** Deja libre un turno reservado, salvo que se haya vuelto a intentar después. */
  private async release(id: string, startedAt: Date): Promise<void> {
    await this.ctx.db
      .update(contracts)
      .set({ paymentBy: null, paymentStartedAt: null })
      .where(
        and(
          eq(contracts.id, id),
          isNull(contracts.paidAt),
          eq(contracts.paymentStartedAt, startedAt),
        ),
      );
  }

  /** Apunta el turno como pagado, una sola vez. */
  private async confirm(row: ContractRow, payerId: string, paymentId: string): Promise<void> {
    const [confirmed] = await this.ctx.db
      .update(contracts)
      .set({ paidAt: this.ctx.clock.now(), paymentId, paymentBy: payerId })
      .where(and(eq(contracts.id, row.id), isNull(contracts.paidAt)))
      .returning({ id: contracts.id });
    if (confirmed) {
      await this.companies.log(row.companyId, payerId, 'turno-pagado', row.jobTitle);
    }
  }

  /** Aclara un pago que se quedó a medias: si la Cartera lo hizo, consta pagado; si no, queda libre. */
  private async settle(row: ContractRow): Promise<boolean> {
    const { paymentBy, paymentStartedAt } = row;
    const overdue = this.ctx.clock.now().getTime() - PAYMENT_GRACE_MS;
    if (!this.ctx.wallet || !paymentBy || !paymentStartedAt || row.paidAt) return false;
    if (paymentStartedAt.getTime() > overdue) return false;
    const payment = await this.ctx.wallet.findPayment(paymentBy, row.id);
    if (payment) await this.confirm(row, paymentBy, payment.id);
    else await this.release(row.id, paymentStartedAt);
    return payment !== null;
  }

  /** Repasa los pagos a medias, por si el servidor se paró entre la Cartera y Trabajo. */
  async settlePayments(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - PAYMENT_GRACE_MS);
    const stale = await this.ctx.db
      .select()
      .from(contracts)
      .where(and(isNull(contracts.paidAt), lt(contracts.paymentStartedAt, before)));
    let confirmed = 0;
    for (const row of stale) {
      // Uno que falla no deja sin repasar a los demás; vuelve a tocarle en la siguiente pasada.
      confirmed += (await this.settle(row).catch(() => false)) ? 1 : 0;
    }
    return confirmed;
  }

  /** Turnos firmados y sin pagar de unas empresas, con la persona que los hizo aún en LUMEN. */
  async hasUnpaid(companyIds: string[]): Promise<boolean> {
    if (!companyIds.length) return false;
    const [row] = await this.ctx.db
      .select({ id: contracts.id })
      .from(contracts)
      .where(
        and(
          inArray(contracts.companyId, companyIds),
          eq(contracts.period, 'hora'),
          isNotNull(contracts.workerSignedAt),
          isNull(contracts.paidAt),
          ne(contracts.workerName, ''),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  /** Valoración a la otra parte (TRA-28): con el contrato firmado y una sola vez por lado. */
  async rate(accountId: string, id: string, input: WorkRating): Promise<WorkContract> {
    const [row, side] = await this.mine(accountId, id);
    // Se valora lo trabajado: firmado y desde el día en que empieza.
    if (!row.workerSignedAt || row.startsOn > workDay(this.ctx.clock.now())) {
      throw new LumenError('CONFLICT');
    }
    // Quien gestiona la empresa no la valora, aunque también haya trabajado en ella.
    if (side === 'trabajador' && (await this.companies.manages(accountId, row.companyId))) {
      throw new LumenError('FORBIDDEN');
    }
    const inserted = await this.ctx.db
      .insert(ratings)
      .values({ contractId: id, side, ...input, at: this.ctx.clock.now() })
      .onConflictDoNothing()
      .returning({ side: ratings.side });
    if (!inserted.length) throw new LumenError('CONFLICT');
    return this.view(side, row);
  }

  /**
   * Baja de la cuenta: lo que no llegó a firmar deja de estar pendiente y sus contratos quedan sin
   * nombre; los comentarios que recibió o escribió se borran y quedan solo las estrellas.
   */
  async purge(accountId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .update(contracts)
        .set({ cancelledAt: this.ctx.clock.now(), cancelledBy: 'trabajador' })
        .where(and(eq(contracts.workerId, accountId), unsigned));
      await tx
        .update(ratings)
        .set({ comment: '' })
        .where(
          inArray(
            ratings.contractId,
            tx
              .select({ id: contracts.id })
              .from(contracts)
              .where(eq(contracts.workerId, accountId)),
          ),
        );
      await tx.update(contracts).set({ workerName: '' }).where(eq(contracts.workerId, accountId));
      await tx
        .update(contracts)
        .set({ companySignedBy: null })
        .where(eq(contracts.companySignedBy, accountId));
    });
  }

  /** Valoraciones que ha recibido una persona, con su comentario: para su copia de datos. */
  async ratingsAbout(workerId: string) {
    const rows = await this.ctx.db
      .select({
        job: contracts.jobTitle,
        side: ratings.side,
        stars: ratings.stars,
        comment: ratings.comment,
        at: ratings.at,
      })
      .from(ratings)
      .innerJoin(contracts, eq(contracts.id, ratings.contractId))
      .where(eq(contracts.workerId, workerId))
      .orderBy(desc(ratings.at));
    return rows.map(({ side, at, ...rating }) => ({
      ...rating,
      by: side,
      at: at.toISOString(),
    }));
  }
}
