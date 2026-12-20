import {
  LumenError,
  MODE_DEFAULTS,
  MODE_OPTIONS,
  MODES,
  type ModeKey,
  type ModeSettings,
  type UpdateModeRequest,
} from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { modes } from './schema';

type Choice = keyof (typeof MODE_OPTIONS)[ModeKey];

/** Rechaza valores que el modo no admite: el cliente solo propone, el servidor decide (regla 1). */
function assertAllowed(mode: ModeKey, change: UpdateModeRequest) {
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
}

/** Modos Social, Citas y Trabajo y quién ve cada uno (NUC-09, NUC-10). */
export class ModeService {
  constructor(private readonly ctx: IdentityContext) {}

  async list(accountId: string): Promise<ModeSettings[]> {
    const rows = await this.ctx.db.select().from(modes).where(eq(modes.accountId, accountId));
    return MODES.map((mode) => {
      const row = rows.find((r) => r.mode === mode);
      const settings = row ?? MODE_DEFAULTS[mode];
      return {
        mode,
        enabled: settings.enabled,
        visibility: settings.visibility,
        messages: settings.messages,
        location: settings.location,
      };
    });
  }

  async update(accountId: string, mode: ModeKey, change: UpdateModeRequest): Promise<ModeSettings> {
    assertAllowed(mode, change);
    const current = (await this.list(accountId)).find((m) => m.mode === mode)!;
    const next = { ...current, ...change };
    const values = { ...next, accountId, updatedAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(modes)
      .values(values)
      .onConflictDoUpdate({ target: [modes.accountId, modes.mode], set: values });
    return next;
  }
}
