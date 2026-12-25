import { loadStaffConfig } from './config';
import { openStaff } from './moderation/bootstrap';

const USAGE = 'Uso: node dist/staff-invite.js [--rescate] "Nombre"';

/**
 * Primera invitación al panel interno, solo cuando aún no hay nadie en el personal (SEC-21). La
 * persona abre el panel con el código y registra su llave física; las siguientes se hacen desde el
 * propio panel. Con `--rescate`, cuando se han perdido todas las llaves de seguridad: da de baja a
 * quien las tenía. Solo lee lo del personal: DATABASE_SERVER_URL y STAFF_MASTER_KEY.
 */
async function main(args: string[]) {
  const rescue = args[0] === '--rescate';
  const name = args[rescue ? 1 : 0]?.trim();
  if (!name || name.startsWith('--')) throw new Error(USAGE);
  const { staff, close } = await openStaff(loadStaffConfig());
  try {
    const invite = await staff.keys.bootstrapInvite(name, { rescue });
    process.stdout.write(`Invitación de seguridad para ${name}: ${invite}\n`);
  } finally {
    await close();
  }
}

main(process.argv.slice(2)).catch((error: { code?: string; message?: string }) => {
  const taken = error.code === 'CONFLICT';
  const reason = taken
    ? 'Ya hay alguien de seguridad: que invite desde el panel. Si ha perdido sus llaves, usa --rescate.'
    : (error.message ?? String(error));
  process.stderr.write(`${reason}\n`);
  process.exit(1);
});
