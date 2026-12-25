import type { Pillar } from '@lumen/contracts';
import type { FlagService } from '@lumen/flags';
import type { Staff } from '@lumen/staff';
import { Logger } from '@nestjs/common';
import { databaseSizes } from '../database';
import { failedTasks, lastTaskSuccess, taskFailing } from '../observability/metrics';
import { taskOutcomes } from '../observability/outcomes';
import { safeError } from '../security/logging';

/**
 * Una tarea de fondo: su nombre, como sale en el registro y en la métrica, qué hace y los pilares
 * que tienen que estar en marcha para hacerla.
 */
export type Task = readonly [name: string, work: () => Promise<unknown>, ...needs: Pillar[]];

const logger = new Logger('Tareas');

const enabled = (needs: Pillar[], flags: FlagService) =>
  needs.every((pillar) => flags.isPillarEnabled(pillar));

/**
 * Pasa las tareas de una en una, para no competir con las peticiones. La que falla se anota y no
 * frena a las demás: la siguiente pasada la repite. La de un pilar en pausa espera a que vuelva.
 */
export async function runTasks(tasks: readonly Task[], flags: FlagService): Promise<void> {
  for (const [name, work, ...needs] of tasks) {
    if (!enabled(needs, flags)) {
      // Sin series: si no, la que no se hace a propósito saltaría como parada o averiada (RES-03).
      lastTaskSuccess.remove({ task: name });
      taskFailing.remove({ task: name });
      taskOutcomes.idle(name);
      continue;
    }
    const startedAt = performance.now();
    try {
      await work();
      lastTaskSuccess.setToCurrentTime({ task: name });
      taskFailing.set({ task: name }, 0);
      taskOutcomes.ok(name, Math.round(performance.now() - startedAt));
    } catch (error) {
      failedTasks.inc({ task: name });
      taskFailing.set({ task: name }, 1);
      taskOutcomes.failed(name);
      logger.error({ error: safeError(error) }, `Ha fallado la tarea «${name}»`);
    }
  }
}

/**
 * Comprueba la cadena del registro del personal, entera una vez al día, y deja su última firma en los registros del
 * servidor, fuera de esa base: si alguien borra el final, la firma apuntada ya no está (SEC-21).
 */
export async function checkStaffAudit(staff: Staff): Promise<void> {
  const last = await staff.audit.check();
  logger.log(last, 'Registro del personal intacto');
}

/** Con menos sitio que esto toca borrar o ampliar: llenas, ni siquiera se puede entrar al panel. */
const FULL_RATIO = 0.8;

/**
 * Falla, para que salte en el panel y en las alertas, si a las bases les queda poco sitio (SIM-07).
 */
export async function checkSpace(limit: number | null, sizes = databaseSizes): Promise<void> {
  if (limit === null) return;
  const used = (await sizes()).reduce((total, { bytes }) => total + (bytes ?? 0), 0);
  if (used > limit * FULL_RATIO)
    throw new Error(`Las bases ocupan el ${Math.round((used / limit) * 100)} % de lo que cabe`);
}

/** Repite las tareas cada `everyMs`; si la pasada anterior no ha acabado, no empieza otra. */
export function scheduleTasks(tasks: readonly Task[], everyMs: number, flags: FlagService): void {
  for (const [name, , ...needs] of tasks) {
    taskOutcomes.expect(name);
    // Una que se atasque en la primera pasada también tiene que saltar en las alertas.
    if (enabled(needs, flags)) lastTaskSuccess.setToCurrentTime({ task: name });
  }
  let running = false;
  const pass = async () => {
    if (running) return;
    running = true;
    await runTasks(tasks, flags);
    running = false;
  };
  // También al arrancar: un servidor que se duerme sin tráfico puede no llegar nunca a la hora.
  void pass();
  setInterval(() => void pass(), everyMs).unref();
}
