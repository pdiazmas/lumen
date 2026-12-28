import {
  LumenError,
  messagesIn,
  MODE_DEFAULTS,
  MODE_OPTIONS,
  MODES,
  type ModeKey,
  type ModeSettings,
  type UpdateModeRequest,
} from '@lumen/contracts';
import { and, eq, inArray } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { modes } from './schema';

type Choice = keyof (typeof MODE_OPTIONS)[ModeKey];

/** El cambio que se guarda. Rechaza lo que el modo no admite: el servidor decide (regla 1). */
export function modeChange(mode: ModeKey, asked: UpdateModeRequest): UpdateModeRequest {
  const { messages } = asked;
  const change = messages ? { ...asked, messages: messagesIn(mode, messages) } : asked;
  const invalid = (Object.keys(MODE_OPTIONS[mode]) as Choice[]).filter((key) => {
    const value = change[key];
    return value !== undefined && !(MODE_OPTIONS[mode][key] as readonly string[]).includes(value);
  });
  if (invalid.length)
    throw new LumenError(
      'VALIDATION_FAILED',
      undefined,
      invalid.map((path) => ({ path, message: 'Este modo no admite ese valor.' })),
    );
  return change;
}

const toSettings = (mode: ModeKey, from: Omit<ModeSettings, 'mode'>): ModeSettings => ({
  mode,
  enabled: from.enabled,
  visibility: from.visibility,
  messages: messagesIn(mode, from.messages),
  location: from.location,
});

/** Modos Social, Citas y Trabajo y quién ve cada uno (NUC-09, NUC-10). */
export class ModeService {
  constructor(private readonly ctx: IdentityContext) {}

  async list(accountId: string): Promise<ModeSettings[]> {
    const rows = await this.ctx.db.select().from(modes).where(eq(modes.accountId, accountId));
    return MODES.map((mode) => {
      const row = rows.find((r) => r.mode === mode);
      return toSettings(mode, row ?? MODE_DEFAULTS[mode]);
    });
  }

  async update(accountId: string, mode: ModeKey, asked: UpdateModeRequest): Promise<ModeSettings> {
    const change = modeChange(mode, asked);
    const updatedAt = this.ctx.clock.now();
    // Solo se tocan los campos enviados: dos cambios a la vez no se deshacen el uno al otro.
    await this.ctx.db
      .insert(modes)
      .values({ ...MODE_DEFAULTS[mode], ...change, accountId, mode, updatedAt })
      .onConflictDoUpdate({
        target: [modes.accountId, modes.mode],
        set: { ...change, updatedAt },
      });
    return (await this.list(accountId)).find((m) => m.mode === mode)!;
  }

  /** Cuentas que han apagado un modo. */
  async offIds(mode: ModeKey): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: modes.accountId })
      .from(modes)
      .where(and(eq(modes.mode, mode), eq(modes.enabled, false)));
    return rows.map((row) => row.id);
  }

  /**
   * Los ajustes de un modo que cada cuenta ha elegido, por id. Quien nunca los ha tocado no sale:
   * cada pilar decide qué hacer sin elección (NUC-10).
   */
  async chosen(accountIds: string[], mode: ModeKey): Promise<Map<string, ModeSettings>> {
    if (!accountIds.length) return new Map();
    const rows = await this.ctx.db
      .select()
      .from(modes)
      .where(and(inArray(modes.accountId, accountIds), eq(modes.mode, mode)));
    return new Map(rows.map((row) => [row.accountId, toSettings(mode, row)]));
  }
}
