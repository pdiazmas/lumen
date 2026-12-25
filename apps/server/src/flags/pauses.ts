import type { FlagService } from '@lumen/flags';
import type { Staff } from '@lumen/staff';
import { Logger } from '@nestjs/common';
import { safeError } from '../security/logging';

/** Cada cuánto se repasan: mientras se despliega hay dos servidores y el otro se entera así. */
const REFRESH_MS = 30_000;
const logger = new Logger('Pausas');

/** Aplica las pausas guardadas. Si su base no contesta, se queda con lo último que supo. */
export async function applyPauses(flags: FlagService, staff: Staff): Promise<void> {
  try {
    flags.pause([...(await staff.pauses.current()).keys()]);
  } catch (error) {
    logger.error({ error: safeError(error) }, 'No se han podido leer las pausas');
  }
}

/** Las aplica antes de atender a nadie y las repasa cada poco. */
export async function followPauses(flags: FlagService, staff: Staff): Promise<void> {
  await applyPauses(flags, staff);
  setInterval(() => void applyPauses(flags, staff), REFRESH_MS).unref();
}
