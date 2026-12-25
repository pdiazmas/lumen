import type { Staff } from '@lumen/staff';
import { Logger } from '@nestjs/common';
import { failedTasks, lastTaskSuccess } from '../observability/metrics';
import { safeError } from '../security/logging';

/** Una tarea de fondo: su nombre, como sale en el registro y en la métrica, y qué hace. */
export type Task = readonly [name: string, work: () => Promise<unknown>];

const logger = new Logger('Tareas');

/**
 * Pasa las tareas de una en una, para no competir con las peticiones. La que falla se anota y no
 * frena a las demás: la siguiente pasada la repite.
 */
export async function runTasks(tasks: readonly Task[]): Promise<void> {
  for (const [name, work] of tasks) {
    try {
      await work();
      lastTaskSuccess.setToCurrentTime({ task: name });
    } catch (error) {
      failedTasks.inc({ task: name });
      logger.error({ error: safeError(error) }, `Ha fallado la tarea «${name}»`);
    }
  }
}

/**
 * Comprueba la cadena entera del registro del personal y deja su última firma en los registros del
 * servidor, fuera de esa base: si alguien borra el final, la firma apuntada ya no está (SEC-21).
 */
export async function checkStaffAudit(staff: Staff): Promise<void> {
  const last = await staff.audit.verifyAll();
  logger.log(last, 'Registro del personal intacto');
}

/** Repite las tareas cada `everyMs`; si la pasada anterior no ha acabado, no empieza otra. */
export function scheduleTasks(tasks: readonly Task[], everyMs: number): void {
  let running = false;
  const pass = async () => {
    if (running) return;
    running = true;
    await runTasks(tasks);
    running = false;
  };
  // También al arrancar: un servidor que se duerme sin tráfico puede no llegar nunca a la hora.
  void pass();
  setInterval(() => void pass(), everyMs).unref();
}
