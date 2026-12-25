import type { FlagService } from '@lumen/flags';
import type { Staff } from '@lumen/staff';
import { Logger } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import { safeError } from '../security/logging';

/** Cada cuánto se repasan: mientras se despliega hay dos servidores y el otro se entera así. */
const REFRESH_MS = 30_000;
const logger = new Logger('Pausas');

const readPauses = async (flags: FlagService, staff: Staff) =>
  flags.pause([...(await staff.pauses.current()).keys()]);

/** Aplica las pausas guardadas. Si su base no contesta, se queda con lo último que supo. */
export async function applyPauses(flags: FlagService, staff: Staff): Promise<void> {
  try {
    await readPauses(flags, staff);
  } catch (error) {
    logger.error({ error: safeError(error) }, 'No se han podido leer las pausas');
  }
}

/**
 * Las aplica antes de atender a nadie y las repasa cada poco. Recién arrancado aún no sabe ninguna:
 * sin leerlas abriría lo que alguien paró y haría sus pagos, así que insiste y, si no, no arranca
 * (DOR-01).
 */
export async function followPauses(
  flags: FlagService,
  staff: Staff,
  { tries = 5, waitMs = 1_000 } = {},
): Promise<void> {
  for (let left = tries - 1; ; left -= 1) {
    try {
      await readPauses(flags, staff);
      break;
    } catch (error) {
      if (!left) throw error;
      await sleep(waitMs);
    }
  }
  setInterval(() => void applyPauses(flags, staff), REFRESH_MS).unref();
}
