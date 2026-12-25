import type { AuditEntry, AuditPage, StaffMember } from '@lumen/contracts';
import { keyedDigest, pseudonymize } from '@lumen/crypto';
import { and, arrayContains, asc, desc, eq, gt, gte, ilike, lt, or, sql } from 'drizzle-orm';
import type { StaffContext, StaffDb } from './context';
import { audit, auditCheck, members } from './schema';

export interface AuditInput {
  memberId: string | null;
  /** Qué se hizo, en palabras del panel: «Ficha de usuario», «Decisión de moderación»… */
  action: string;
  /** Cuenta afectada; se guarda seudonimizada. */
  accountId?: string | null;
  caseRef?: string | null;
  /** «Automático» o el nombre de quien aprobó el acceso. */
  approvedBy?: string | null;
  /** Cuentas que salieron en una lista: también se han visto (SIM-06). */
  listed?: string[];
}

export interface AuditFilter {
  days: number;
  /** Parte del nombre del miembro, de la acción o del número de caso, o el identificador de una cuenta. */
  text?: string;
  /** Solo las anteriores a esta línea. */
  before?: number;
}

type AuditRow = typeof audit.$inferSelect;
const GENESIS = 'lumen.staff.audit';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PAGE = 200;
/** Líneas que se comprueban de una vez: pocas, porque entre tanda y tanda pasan las peticiones. */
const VERIFY_BATCH = 200;
/** Cada cuánto se repasa el registro desde la primera línea: crece siempre, y cada hora era caro. */
const WHOLE_EVERY_MS = 86_400_000;

interface Anchor {
  seq: number;
  mac: string;
}

/** Lo que firma cada línea: sus datos y la firma de la anterior. */
const payload = (row: Omit<AuditRow, 'seq' | 'mac'>, previous: string) =>
  JSON.stringify([
    previous,
    row.at.toISOString(),
    row.memberId,
    row.action,
    row.subject,
    row.caseRef,
    row.approvedBy,
    // Las líneas sin lista se firman como siempre: las anteriores a esta columna siguen valiendo.
    ...(row.listed ? [row.listed] : []),
  ]);

/** Registro de accesos y acciones del personal (SEC-21, TRV-22). */
export class AuditService {
  /** Última línea comprobada por este servidor o, recién arrancado, por el anterior. */
  private anchor: Anchor = { seq: 0, mac: GENESIS };
  /** El último repaso no cuadró: la página parte de la última línea comprobada y no lo vería. */
  private broken = false;

  constructor(private readonly ctx: StaffContext) {}

  subject(accountId: string): string {
    return pseudonymize(accountId, this.ctx.keys.audit);
  }

  /** Con el identificador de una cuenta, todo lo que se ha hecho o visto de esa persona. */
  private matching(text: string) {
    if (UUID.test(text)) {
      const subject = this.subject(text.toLowerCase());
      return or(eq(audit.subject, subject), arrayContains(audit.listed, [subject]));
    }
    const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return or(ilike(audit.action, like), ilike(audit.caseRef, like), ilike(members.name, like));
  }

  /** Con `db`, dentro de la transacción de la acción: sin línea no hay acción, ni al revés. */
  async record(input: AuditInput, db: StaffDb = this.ctx.db): Promise<void> {
    await db.transaction(async (tx) => {
      // Una línea cada vez, para que la cadena no se bifurque.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${GENESIS}))`);
      const [last] = await tx
        .select({ mac: audit.mac })
        .from(audit)
        .orderBy(desc(audit.seq))
        .limit(1);
      const row = {
        at: this.ctx.clock.now(),
        memberId: input.memberId,
        action: input.action,
        subject: input.accountId ? this.subject(input.accountId) : null,
        caseRef: input.caseRef ?? null,
        approvedBy: input.approvedBy ?? null,
        listed: input.listed?.length ? input.listed.map((id) => this.subject(id)) : null,
      };
      const mac = keyedDigest(payload(row, last?.mac ?? GENESIS), this.ctx.keys.audit);
      await tx.insert(audit).values({ ...row, mac });
    });
  }

  /** Líneas de los últimos días, de la más nueva a la más antigua, y si la cadena sigue intacta. */
  async page({ days, text, before }: AuditFilter): Promise<AuditPage> {
    const since = new Date(this.ctx.clock.now().getTime() - days * 86_400_000);
    const rows = await this.ctx.db
      .select({ row: audit, member: members })
      .from(audit)
      .leftJoin(members, eq(members.id, audit.memberId))
      .where(
        and(
          gte(audit.at, since),
          before ? lt(audit.seq, before) : undefined,
          text ? this.matching(text) : undefined,
        ),
      )
      .orderBy(desc(audit.seq))
      .limit(PAGE + 1);
    const entries = rows.slice(0, PAGE).map(({ row, member }): AuditEntry => ({
      seq: row.seq,
      at: row.at.toISOString(),
      staff: member ? toMember(member) : null,
      action: row.action,
      subject: row.subject,
      caseRef: row.caseRef,
      approvedBy: row.approvedBy,
    }));
    const next = rows.length > PAGE ? entries.at(-1)!.seq : null;
    return { entries, next, intact: !this.broken && (await this.verify()) };
  }

  /**
   * Comprueba la cadena desde la última línea ya comprobada: una línea nueva cambiada o insertada a
   * mano la rompe, y también que falte la del ancla (alguien ha cortado el final).
   */
  async verify(): Promise<boolean> {
    if (this.anchor.seq === 0) this.anchor = (await this.lastWhole()) ?? this.anchor;
    const { seq, mac } = this.anchor;
    if (seq > 0) {
      const [kept] = await this.ctx.db
        .select({ mac: audit.mac })
        .from(audit)
        .where(eq(audit.seq, seq));
      if (kept?.mac !== mac) return false;
    }
    return this.verifyFrom(this.anchor);
  }

  /**
   * El repaso de cada hora: lo nuevo y, una vez al día, la cadena entera, que también ve cambios en
   * las líneas antiguas. Devuelve la última, para guardarla fuera de esta base y poder ver si alguien
   * corta el final.
   */
  async check(): Promise<Anchor> {
    const now = this.ctx.clock.now();
    const whole = await this.lastWhole();
    const recent = whole && now.getTime() - whole.at.getTime() < WHOLE_EVERY_MS;
    this.broken =
      !(await this.verify()) || !(recent || (await this.verifyFrom({ seq: 0, mac: GENESIS })));
    if (this.broken) throw new Error('El registro del personal no está intacto');
    if (!recent) await this.saveWhole(now);
    return this.anchor;
  }

  /** La última comprobación entera, si nadie la ha tocado. */
  private async lastWhole(): Promise<(Anchor & { at: Date }) | null> {
    const [row] = await this.ctx.db.select().from(auditCheck);
    return row && this.sign(row, row.at) === row.signature ? row : null;
  }

  private async saveWhole(at: Date): Promise<void> {
    const { seq, mac } = this.anchor;
    const values = { seq, mac, at, signature: this.sign(this.anchor, at) };
    await this.ctx.db
      .insert(auditCheck)
      .values(values)
      .onConflictDoUpdate({ target: auditCheck.id, set: values });
  }

  private sign({ seq, mac }: Anchor, at: Date): string {
    return keyedDigest(JSON.stringify([seq, mac, at.toISOString()]), this.ctx.keys.audit);
  }

  private async verifyFrom(start: Anchor): Promise<boolean> {
    const { anchor } = this;
    let last = start;
    for (;;) {
      const rows = await this.ctx.db
        .select()
        .from(audit)
        .where(gt(audit.seq, last.seq))
        .orderBy(asc(audit.seq))
        .limit(VERIFY_BATCH);
      for (const row of rows) {
        if (keyedDigest(payload(row, last.mac), this.ctx.keys.audit) !== row.mac) return false;
        if (row.seq === anchor.seq && row.mac !== anchor.mac) return false;
        last = { seq: row.seq, mac: row.mac };
      }
      if (rows.length < VERIFY_BATCH) break;
    }
    // Falta la última que se comprobó: alguien ha cortado el final.
    if (last.seq < anchor.seq) return false;
    if (last.seq > this.anchor.seq) this.anchor = last;
    return true;
  }
}

export const toMember = (row: typeof members.$inferSelect): StaffMember => ({
  id: row.id,
  name: row.name,
  role: row.role,
});
