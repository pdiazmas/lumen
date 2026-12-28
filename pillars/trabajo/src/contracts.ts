import { isDeepStrictEqual } from 'node:util';
import {
  hasShiftBegun,
  LumenError,
  START_MAX_DAYS,
  isShiftOver,
  type CompanyActivity,
  type ContractOffer,
  type ContractSide,
  type ShiftPlan,
  type WorkContract,
  type WorkContractList,
  type WorkRating,
  type WorkSettlement,
  workDay,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { CompanyService } from './companies';
import { atomically, exclusively, type TrabajoContext } from './context';
import {
  lapsed,
  lastDay,
  notWorked,
  overdue,
  payable,
  paidHours,
  shiftTotal,
  signable,
  signed,
  unsigned,
} from './contract-state';
import { owedBy, splitByAccount, withAccount } from './debts';
import { assertLegitimate } from './fraud';
import { assertFloor, type JobRow, type JobService } from './jobs';
import type { ProfileService } from './profiles';
import { following, inOrder, pageOf, rankOf, type Ranking } from './ranked';
import { applications, contracts, jobs, ratings } from './schema';
import { clashes } from './shifts';

type ContractRow = typeof contracts.$inferSelect;

const CONTRACTS_SHOWN = 100;
const DAY_MS = 24 * 3_600_000;
/** Contratos que se pueden enviar en un día por la misma candidatura. */
const OFFERS_PER_DAY = 5;
/**
 * Primero, lo que hay que firmar (0); luego, lo que viene, por fecha (un puesto por día); y al final,
 * lo cerrado. Lo que se debe va delante para quien lo paga, y tras sus próximos turnos para quien lo
 * cobra: de aquí a 100.000 días caben todas las fechas.
 */
const openFirst = (today: string, side: ContractSide): Ranking => ({
  id: contracts.id,
  rank: rankOf(sql`case
  when ${contracts.cancelledAt} is not null then 300000
  when ${contracts.workerSignedAt} is null then case when ${lastDay} < ${today} then 300000 else 0 end
  ${side === 'empresa' ? sql`when ${payable(today)} then 1` : sql`when ${overdue(today)} then 100000`}
  when ${contracts.paidAt} is null and ${lastDay} >= ${today} then ${contracts.startsOn}::date - date '2000-01-01'
  else 200000 end`),
});
const startError = { path: 'startsOn', message: 'Fuera de plazo.' };

/** El horario con las horas firmadas, que mandan sobre las de la oferta. */
const shiftFor = (plan: ShiftPlan | null, hours: number | null) =>
  plan && { ...plan, hours: hours ?? plan.hours };

/** Cómo se apunta que la persona lo deje sin efecto: no es lo mismo renunciar que aceptar un favor. */
const declined = (row: ContractRow) =>
  !row.workerSignedAt
    ? 'contrato-rechazado'
    : row.releaseAskedAt
      ? 'anulacion-aceptada'
      : 'contrato-renunciado';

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
    const now = this.ctx.clock.now();
    const owed = rows.filter(
      (row) =>
        side === 'trabajador' &&
        shiftTotal(row) &&
        row.workerSignedAt &&
        !row.paidAt &&
        !row.cancelledAt,
    );
    const [reachable, employers, mine] = await Promise.all([
      withAccount(
        this.ctx,
        owed.map((row) => row.workerId),
      ),
      this.companies.rows([...new Set(owed.map((row) => row.companyId))]),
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
      companyName: row.companyName,
      workerName: row.workerName,
      payCents: row.payCents,
      period: row.period,
      agreement: row.agreement,
      hours: row.hours,
      totalCents: shiftTotal(row),
      startsOn: row.startsOn,
      ...(row.jobContract ? { jobContract: row.jobContract } : {}),
      ...(row.endsOn ? { endsOn: row.endsOn } : {}),
      terms: row.terms,
      companySignedAt: row.companySignedAt.toISOString(),
      workerSignedAt: row.workerSignedAt?.toISOString() ?? null,
      paidAt: row.paidAt?.toISOString() ?? null,
      ...(row.cancelledAt
        ? { cancelled: { at: row.cancelledAt.toISOString(), by: row.cancelledBy ?? 'empresa' } }
        : {}),
      myRating: stars.get(row.id) ?? null,
      ...(row.shiftPlan ? { shiftPlan: row.shiftPlan } : {}),
      ...(row.workedHours ? { workedHours: row.workedHours } : {}),
      ...(row.askedHours && row.askedHoursBy
        ? { askedHours: { hours: row.askedHours, by: row.askedHoursBy } }
        : {}),
      ...(row.releaseAskedAt ? { releaseAskedAt: row.releaseAskedAt.toISOString() } : {}),
      ...(!row.workerSignedAt &&
      !row.cancelledAt &&
      isShiftOver(row.startsOn, shiftFor(row.shiftPlan, row.hours), now)
        ? { expired: true as const }
        : {}),
      ...(owed.includes(row)
        ? employers.get(row.companyId)?.closedAt
          ? { companyGone: true as const }
          : reachable.has(row.workerId)
            ? {}
            : { needsAccount: true as const }
        : {}),
      // Retirarse sin firmar también borra el nombre, y no es irse de LUMEN.
      ...(row.workerName || !row.workerSignedAt ? {} : { workerGone: true as const }),
    }));
  }

  private today = () => workDay(this.ctx.clock.now());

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
    const { jobId, candidateId } = application;
    const { companyId } = await this.jobs.row(jobId);
    await this.companies.assertRecruiter(actorId, companyId);
    // Nadie se contrata a sí mismo: la otra parte tiene que ser otra persona.
    if (candidateId === actorId) throw new LumenError('FORBIDDEN');
    await this.companies.assertSeen(companyId);
    assertLegitimate(input.terms);
    const worker = await this.profiles.get(candidateId);
    if (!worker) throw new LumenError('CONFLICT');
    const [blocked, active] = await Promise.all([
      this.ctx.identity.isBlockedBetween(actorId, candidateId),
      this.ctx.identity.activeAmong([candidateId]),
    ]);
    // Sin decir por qué: una medida de LUMEN o un bloqueo no se cuentan a la empresa.
    if (blocked || !active.has(candidateId)) throw new LumenError('CONFLICT');
    const row = await exclusively(this.ctx, `contract:${jobId}:${candidateId}`, async (tx) => {
      // Se bloquea siempre en este orden: empresa, oferta, candidatura y contrato.
      const { name } = await this.companies.assertOpen(tx, companyId);
      const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('share');
      // La candidatura se vuelve a mirar: podría haberse retirado mientras tanto.
      const [current] = await tx
        .select({ status: applications.status })
        .from(applications)
        .where(eq(applications.id, applicationId))
        .for('update');
      if (current?.status !== 'finalista') throw new LumenError('CONFLICT');
      const agreed = this.agreed(job!, input);
      const theirs = and(eq(contracts.jobId, jobId), eq(contracts.workerId, candidateId));
      const now = this.ctx.clock.now();
      // El que caducó sin firmar deja sitio a otro.
      await tx
        .update(contracts)
        .set({ cancelledAt: now, cancelledBy: 'empresa' })
        .where(and(theirs, lapsed(this.today())));
      // Uno vivo por oferta y persona, aunque se haya retirado y vuelto a inscribir.
      const [live] = await tx
        .select()
        .from(contracts)
        .where(and(theirs, isNull(contracts.cancelledAt)));
      // Las mismas condiciones a la misma candidatura son un reintento.
      if (
        live?.applicationId === applicationId &&
        isDeepStrictEqual({ ...live, ...agreed }, live)
      ) {
        return live;
      }
      if (live) throw new LumenError('CONFLICT');
      // Enviar y anular sin parar llena de avisos a la persona.
      const lately = gte(contracts.companySignedAt, new Date(now.getTime() - DAY_MS));
      if ((await tx.$count(contracts, and(theirs, lately))) >= OFFERS_PER_DAY) {
        throw new LumenError('LIMIT_REACHED');
      }
      const [sent] = await tx
        .insert(contracts)
        .values({
          ...agreed,
          id: uuidv7(),
          applicationId,
          companyName: name,
          workerId: candidateId,
          workerName: worker.name,
          companySignedBy: actorId,
          companySignedAt: now,
        })
        .returning();
      await this.companies.records.add(companyId, actorId, 'contrato-enviado', job!.title, {
        db: tx,
      });
      return sent!;
    });
    return this.view('empresa', row);
  }

  /** Las condiciones que pone la oferta y las que añade la empresa al enviar el contrato. */
  private agreed(job: JobRow, { startsOn, hours, endsOn, terms }: ContractOffer) {
    // Retirada por denuncias: no se cierra ningún contrato hasta que LUMEN la revise.
    if (job.hiddenAt) throw new LumenError('JOB_CLOSED');
    if ((job.contract === 'turno') !== (hours !== null)) throw new LumenError('VALIDATION_FAILED');
    this.assertStart(startsOn, job, hours);
    const until = job.contract === 'temporal' ? (endsOn ?? null) : null;
    if (until && until < startsOn) throw new LumenError('VALIDATION_FAILED');
    // El mínimo es el del día en que se empieza, no el del día en que se publicó.
    assertFloor(job, startsOn);
    return {
      jobId: job.id,
      companyId: job.companyId,
      jobTitle: job.title,
      payCents: job.salaryMinCents,
      period: job.salaryPeriod,
      agreement: job.agreement,
      shiftPlan: job.shiftPlan,
      jobContract: job.contract,
      hours,
      startsOn,
      endsOn: until,
      terms,
    };
  }

  /** Un turno empieza el día de la oferta y sin haber acabado; lo demás, de hoy a un año. */
  private assertStart(startsOn: string, { shiftDay, shiftPlan }: JobRow, hours: number | null) {
    const now = this.ctx.clock.now();
    const inTime =
      !isShiftOver(startsOn, shiftFor(shiftPlan, hours), now) &&
      startsOn <= workDay(now, START_MAX_DAYS);
    if (!inTime || (shiftDay && startsOn !== shiftDay)) {
      throw new LumenError('VALIDATION_FAILED', undefined, [startError]);
    }
  }

  listMine(workerId: string, after?: string, size = CONTRACTS_SHOWN): Promise<WorkContractList> {
    return this.page('trabajador', eq(contracts.workerId, workerId), after, size);
  }

  /**
   * Lo que queda por pagar antes de irse de LUMEN: los turnos que deben las empresas de las que
   * responde, y los que le deben a ella.
   */
  async settlement(accountId: string): Promise<WorkSettlement> {
    const [owed, due] = await Promise.all([
      this.companies.ownedIds(accountId).then((ids) => owedBy(this.ctx, ids)),
      this.ctx.db
        .select()
        .from(contracts)
        .where(and(eq(contracts.workerId, accountId), payable(this.today())))
        .orderBy(contracts.startsOn, contracts.id),
    ]);
    const { payable: now, waiting } = await splitByAccount(this.ctx, owed);
    const [toPay, toWait, all] = await Promise.all([
      this.views('empresa', now),
      this.views('empresa', waiting),
      this.views('trabajador', due),
    ]);
    // Lo de una empresa que ya cerró no se va a cobrar por aquí, se vaya o se quede.
    const toCollect = all.filter((contract) => !contract.companyGone);
    return { toPay, toWait, toCollect };
  }

  private async page(
    side: ContractSide,
    where: SQL | undefined,
    after?: string,
    size = CONTRACTS_SHOWN,
  ): Promise<WorkContractList> {
    const order = openFirst(this.today(), side);
    const read = await this.ctx.db
      .select({ rank: order.rank, row: contracts })
      .from(contracts)
      .where(and(where, following(order, after)))
      .orderBy(...inOrder(order))
      .limit(size + 1);
    const { rows, next } = pageOf(read, size);
    return { contracts: await this.views(side, rows), ...(next ? { next } : {}) };
  }

  /** Contratos enviados que esperan la firma de la persona, para el centro de avisos. */
  unsignedFor(workerId: string): Promise<{ id: string; at: Date }[]> {
    return this.ctx.db
      .select({ id: contracts.id, at: contracts.companySignedAt })
      .from(contracts)
      .where(and(eq(contracts.workerId, workerId), signable(this.today())))
      .orderBy(desc(contracts.id))
      .limit(CONTRACTS_SHOWN);
  }

  async ofCompany(actorId: string, companyId: string, after?: string): Promise<WorkContractList> {
    await this.companies.assertManager(actorId, companyId);
    // Quien es del equipo y además tiene contrato con la empresa no gestiona el suyo: lo ve y lo
    // valora como persona contratada, en sus candidaturas.
    const others = and(eq(contracts.companyId, companyId), ne(contracts.workerId, actorId));
    return this.page('empresa', others, after);
  }

  /** Firma de la persona contratada. Firmar dos veces deja la primera fecha. */
  async sign(workerId: string, id: string): Promise<WorkContract> {
    const row = await this.row(id);
    if (row.workerId !== workerId) throw new LumenError('NOT_FOUND');
    if (row.workerSignedAt) return this.view('trabajador', row);
    // Con una medida no se empieza nada (D-245), tampoco lo que ya le habían ofrecido.
    if ((await this.ctx.identity.restrictedAmong([workerId])).size) {
      throw new LumenError('JOB_CLOSED');
    }
    // Retirada por denuncias, o con una medida sobre quien responde de la empresa, no se cierra
    // ningún trato: el contrato espera a que LUMEN la revise.
    const job = await this.jobs.row(row.jobId);
    // También si la persona es del equipo: por ahí saldría el dinero de una cuenta con una medida.
    if (job.hiddenAt || (await this.companies.unattended([row.companyId])).size) {
      throw new LumenError('JOB_CLOSED');
    }
    // Una firma detrás de otra: dos turnos a la misma hora no se firman a la vez.
    const done = await exclusively(this.ctx, `sign:${workerId}`, async (tx) => {
      // Nadie puede estar en dos turnos a la vez: las dos empresas contarían con la persona.
      const now = this.ctx.clock.now();
      // Acabado ya no se firma: crearía una deuda por un turno que quizá hizo otra persona.
      const over = isShiftOver(row.startsOn, shiftFor(row.shiftPlan, row.hours), now);
      if (over) return undefined;
      if (await clashes(tx, workerId, row, id)) throw new LumenError('SHIFT_OVERLAP');
      const [signedNow] = await tx
        .update(contracts)
        .set({ workerSignedAt: now })
        .where(and(eq(contracts.id, id), unsigned))
        .returning();
      if (signedNow) {
        await this.companies.records.add(row.companyId, null, 'contrato-firmado', row.jobTitle, {
          db: tx,
        });
      }
      return signedNow;
    });
    if (!done) {
      // Alguien llegó antes: si fue otra firma mía, vale; si se anuló, ya no se puede.
      const current = await this.row(id);
      if (current.cancelledAt || !current.workerSignedAt) throw new LumenError('CONFLICT');
      return this.view('trabajador', current);
    }
    return this.view('trabajador', done);
  }

  /**
   * Deja un contrato sin efecto (TRA-26). Sin firmar, la persona lo rechaza o la empresa lo anula.
   * Firmado obliga a las dos partes: la persona puede renunciar antes del día en que empieza, y la
   * empresa solo puede pedirlo; si la persona acepta, también después (no pudo ir, no se hizo).
   */
  async cancel(accountId: string, id: string): Promise<WorkContract> {
    const [row, side] = await this.mine(accountId, id);
    if (row.cancelledAt) return this.view(side, row);
    if (side === 'empresa') await this.companies.assertDebtor(accountId, row.companyId);
    if (row.workerSignedAt && side === 'empresa') return this.askRelease(accountId, row);
    const mayQuit = and(
      signed,
      isNull(contracts.paidAt),
      isNull(contracts.payingAt),
      or(gt(contracts.startsOn, this.today()), isNotNull(contracts.releaseAskedAt)),
    );
    return this.change(
      side,
      and(eq(contracts.id, id), side === 'empresa' ? unsigned : or(unsigned, mayQuit)),
      { cancelledAt: this.ctx.clock.now(), cancelledBy: side },
      (done) => (side === 'empresa' ? [accountId, 'contrato-anulado'] : [null, declined(done)]),
    );
  }

  /** Cambia el contrato, si sigue en el punto que se espera, y lo apunta en el registro a la vez. */
  private async change(
    side: ContractSide,
    where: SQL | undefined,
    set: Partial<ContractRow>,
    entry: (row: ContractRow) => [actorId: string | null, action: CompanyActivity['action']],
  ): Promise<WorkContract> {
    const row = await atomically(this.ctx, async (tx) => {
      const [done] = await tx.update(contracts).set(set).where(where).returning();
      if (!done) throw new LumenError('CONFLICT');
      await this.companies.records.add(done.companyId, ...entry(done), done.jobTitle, { db: tx });
      return done;
    });
    return this.view(side, row);
  }

  /** Un turno, mientras no se haya pagado; un puesto fijo, solo antes de empezar. */
  private async askRelease(actorId: string, row: ContractRow): Promise<WorkContract> {
    if (row.releaseAskedAt) return this.view('empresa', row);
    return this.change(
      'empresa',
      and(
        eq(contracts.id, row.id),
        signed,
        isNull(contracts.paidAt),
        isNull(contracts.releaseAskedAt),
        or(eq(contracts.period, 'hora'), gt(contracts.startsOn, this.today())),
      ),
      { releaseAskedAt: this.ctx.clock.now() },
      () => [actorId, 'anulacion-pedida'],
    );
  }

  /**
   * Las horas de verdad, si no fueron las firmadas (TRA-27): una parte dice cuántas y la otra las
   * acepta diciendo las mismas. Decir las que ya cuentan descarta la propuesta que haya, propia o
   * ajena. Desde que empieza el turno y hasta que se paga.
   */
  async agreeHours(accountId: string, id: string, hours: number): Promise<WorkContract> {
    const [row, side] = await this.mine(accountId, id);
    const current = paidHours(row);
    const { askedHours, askedHoursBy } = row;
    if (current === hours && !askedHours) return this.view(side, row);
    if (!hasShiftBegun(row.startsOn, row.shiftPlan, this.ctx.clock.now()))
      throw new LumenError('CONFLICT');
    const none = { askedHours: null, askedHoursBy: null, askedHoursAt: null };
    const accepts = askedHours === hours && askedHoursBy !== side;
    const change = accepts
      ? { ...none, workedHours: hours }
      : current === hours
        ? none
        : { askedHours: hours, askedHoursBy: side, askedHoursAt: this.ctx.clock.now() };
    const [changed] = await this.ctx.db
      .update(contracts)
      .set(change)
      .where(
        and(
          eq(contracts.id, id),
          signed,
          eq(contracts.period, 'hora'),
          isNull(contracts.paidAt),
          isNull(contracts.payingAt),
          // Lo que se acepta es lo que se ha leído: si la otra parte lo ha cambiado, se vuelve a mirar.
          askedHours ? eq(contracts.askedHours, askedHours) : isNull(contracts.askedHours),
          askedHoursBy ? eq(contracts.askedHoursBy, askedHoursBy) : undefined,
        ),
      )
      .returning();
    if (!changed) throw new LumenError('CONFLICT');
    return this.view(side, changed);
  }

  /**
   * Paga el turno a la cuenta LUMEN de quien lo hizo (TRA-27). El importe lo calcula el servidor:
   * horas por precio de la hora. Paga quien gestiona la empresa, desde su cuenta de Banco y a partir
   * del día del turno. El contrato hace de clave de la operación: la Cartera no lo paga dos veces,
   * tampoco si lo intentan dos gestores o si la respuesta se perdió. Solo consta pagado cuando ella
   * lo confirma (PRI-13). Mientras tanto queda «pagándose», y ya no se puede dejar sin efecto. Con
   * otras horas propuestas y sin acordar no se paga: primero se contesta.
   */
  async pay(actorId: string, id: string): Promise<WorkContract> {
    const row = await this.row(id);
    await this.companies.assertDebtor(actorId, row.companyId);
    if (row.paidAt) return this.view('empresa', row);
    const agreed = row.workerSignedAt && !row.cancelledAt;
    if (!shiftTotal(row) || !agreed || row.startsOn > this.today()) {
      throw new LumenError('CONFLICT');
    }
    if (!this.ctx.wallet) throw new LumenError('PILLAR_DISABLED');
    if (!(await withAccount(this.ctx, [actorId])).has(actorId)) {
      throw new LumenError('PAYER_UNAVAILABLE');
    }
    const payingAt = this.ctx.clock.now();
    const [held] = await this.ctx.db
      .update(contracts)
      .set({ payingAt })
      .where(and(eq(contracts.id, id), isNull(contracts.cancelledAt), isNull(contracts.askedHours)))
      .returning();
    // El importe, con las horas de cuando se empieza a pagar: a partir de aquí ya no cambian.
    const amountCents = held && shiftTotal(held);
    if (!amountCents) throw new LumenError('CONFLICT');
    const payment = await this.ctx.wallet
      .pay(actorId, {
        to: row.workerId,
        amountCents,
        concept: row.jobTitle.slice(0, 140),
        idempotencyKey: id,
      })
      .catch(async (error: unknown) => {
        // Un «no» de la Cartera es seguro; con cualquier otro fallo el dinero podría haber salido, y
        // el contrato sigue «pagándose» hasta que se repita el pago.
        if (!(error instanceof LumenError)) throw error;
        await this.ctx.db
          .update(contracts)
          .set({ payingAt: null })
          .where(and(eq(contracts.id, id), eq(contracts.payingAt, payingAt)));
        throw error.code === 'NOT_FOUND' ? new LumenError('PAYEE_UNAVAILABLE') : error;
      });
    await atomically(this.ctx, async (tx) => {
      const paid = await tx
        .update(contracts)
        .set({ paidAt: this.ctx.clock.now(), paymentId: payment.id })
        .where(and(eq(contracts.id, id), isNull(contracts.paidAt)))
        .returning({ id: contracts.id });
      // Otra persona del equipo lo pagaba a la vez y ya consta: no se apunta dos veces.
      if (!paid.length) return;
      await this.companies.records.add(row.companyId, actorId, 'turno-pagado', row.jobTitle, {
        db: tx,
      });
    });
    return this.view('empresa', await this.row(id));
  }

  /** Valoración a la otra parte (TRA-28): con el contrato firmado y una sola vez por lado. */
  async rate(accountId: string, id: string, input: WorkRating): Promise<WorkContract> {
    const [row, side] = await this.mine(accountId, id);
    // Se valora lo trabajado: firmado y desde el día en que empieza.
    if (!row.workerSignedAt || row.cancelledAt || row.startsOn > this.today()) {
      throw new LumenError('CONFLICT');
    }
    // Quien gestiona la empresa no la valora, aunque también haya trabajado en ella.
    if (side === 'trabajador' && (await this.companies.manages(accountId, row.companyId))) {
      throw new LumenError('FORBIDDEN');
    }
    await this.ctx.db
      .insert(ratings)
      .values({ contractId: id, side, stars: input.stars, at: this.ctx.clock.now() })
      .onConflictDoNothing();
    const rated = await this.view(side, row);
    // Repetir la misma nota es un reintento; cambiarla, no se puede.
    if (rated.myRating !== input.stars) throw new LumenError('CONFLICT');
    return rated;
  }

  /**
   * Baja de la cuenta: lo que no llegó a firmar o a empezar se anula, y la empresa lo ve; sus
   * contratos quedan sin nombre, sus valoraciones, solo en estrellas, y de lo que nunca firmó tampoco
   * quedan las condiciones que le escribieron.
   */
  async purge(accountId: string): Promise<void> {
    const mine = eq(contracts.workerId, accountId);
    await atomically(this.ctx, async (tx) => {
      const dropped = await tx
        .update(contracts)
        .set({ cancelledAt: this.ctx.clock.now(), cancelledBy: 'trabajador' })
        .where(and(mine, or(unsigned, notWorked(workDay(this.ctx.clock.now(), 1)))))
        .returning();
      for (const row of dropped) {
        await this.companies.records.add(row.companyId, null, declined(row), row.jobTitle, {
          db: tx,
        });
      }
      await tx
        .update(contracts)
        .set({ terms: '' })
        .where(and(mine, isNull(contracts.workerSignedAt)));
      await tx
        .update(ratings)
        .set({ comment: '' })
        .where(
          inArray(ratings.contractId, tx.select({ id: contracts.id }).from(contracts).where(mine)),
        );
      await tx.update(contracts).set({ workerName: '' }).where(eq(contracts.workerId, accountId));
      await tx
        .update(contracts)
        .set({ companySignedBy: null })
        .where(eq(contracts.companySignedBy, accountId));
    });
  }
}
