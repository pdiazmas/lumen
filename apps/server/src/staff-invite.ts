import { loadConfig } from './config';
import { openStaff } from './moderation/bootstrap';

/**
 * Primera invitación al panel interno, solo cuando aún no hay nadie en el personal (SEC-21).
 * Uso: node dist/staff-invite.js "Nombre". La persona abre el panel con el código y registra su
 * llave física; las siguientes invitaciones se hacen desde el propio panel.
 */
async function main() {
  const name = process.argv[2]?.trim();
  if (!name) throw new Error('Uso: node dist/staff-invite.js "Nombre"');
  const config = loadConfig();
  if (!config.staff) throw new Error('Falta STAFF_DATABASE_URL');
  const { staff, close } = await openStaff(config.staff);
  try {
    const invite = await staff.keys.bootstrapInvite(name);
    process.stdout.write(`Invitación de seguridad para ${name}: ${invite}\n`);
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
