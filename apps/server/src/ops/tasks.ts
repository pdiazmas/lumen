import type { Pillar } from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import type { Staff } from '@lumen/staff';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleDestroy,
} from '@nestjs/common';
import { databaseSizes } from '../database';
import { failedTasks, lastTaskSuccess, taskFailing } from '../observability/metrics';
import { taskOutcomes } from '../observability/outcomes';
import { safeError } from '../security/logging';

/**
 * Una tarea de fondo: su nombre, como sale en el registro y en la métrica, qué hace y los pilares
 * que tienen que estar en marcha para hacerla.
 */
export type Task = readonly [name: string, work: () => Promise<unknown>, ...needs: Pillar[]];

/**
 * Cuándo se repiten las que fallan, sin esperar a la hora: al despertar, la base puede tardar en
 * contestar, y el servidor gratuito se vuelve a dormir a los quince minutos (DOR-08).
 */
const RETRIES_MS = [120_000, 480_000];

const logger = new Logger('Tareas');

const enabled = (needs: Pillar[], flags: FlagService) =>
  needs.every((pillar) => flags.isPillarEnabled(pillar));

/**
 * Pasa las tareas de una en una, para no competir con las peticiones. La que falla se anota y no
 * frena a las demás. La de un pilar en pausa espera a que vuelva. Devuelve las que han fallado; con
 * `stopping`, no empieza ninguna más.
 */
export async function runTasks(
  tasks: readonly Task[],
  flags: FlagService,
  stopping = () => false,
): Promise<Task[]> {
  const failures: Task[] = [];
  for (const task of tasks) {
    if (stopping()) break;
    const [name, work, ...needs] = task;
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
      failures.push(task);
    }
  }
  return failures;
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

/** Pasa las tareas al arrancar y cada poco, y al parar el servidor acaba la que esté a medias. */
@Injectable()
export class TaskRunner implements OnModuleDestroy, OnApplicationShutdown {
  private running?: Promise<unknown>;
  private stopping = false;
  private report?: (passed: string[], failed: string[]) => Promise<void>;

  constructor(@Inject(FlagService) private readonly flags: FlagService) {}

  /** `report`: qué ha ido bien en cada pasada y qué sigue fallando cuando ya no se repite más. */
  start(tasks: readonly Task[], everyMs: number, report?: TaskRunner['report']): void {
    this.report = report;
    for (const [name, , ...needs] of tasks) {
      taskOutcomes.expect(name);
      // Una que se atasque en la primera pasada también tiene que saltar en las alertas.
      if (enabled(needs, this.flags)) lastTaskSuccess.setToCurrentTime({ task: name });
    }
    // También al arrancar: un servidor que se duerme sin tráfico puede no llegar nunca a la hora.
    void this.pass(tasks);
    setInterval(() => void this.pass(tasks), everyMs).unref();
  }

  /** Si la pasada anterior no ha acabado, no empieza otra. Las que fallan se repiten enseguida. */
  private async pass(tasks: readonly Task[], [next, ...later] = RETRIES_MS): Promise<void> {
    if (this.running || this.stopping) return;
    const pass = runTasks(tasks, this.flags, () => this.stopping);
    this.running = pass;
    const failed = await pass;
    this.running = undefined;
    const names = failed.map(([name]) => name);
    const passed = tasks.map(([name]) => name).filter((name) => !names.includes(name));
    if (!this.stopping) await this.report?.(passed, next ? [] : names);
    if (failed.length && next) setTimeout(() => void this.pass(failed, later), next).unref();
  }

  onModuleDestroy(): void {
    this.stopping = true;
  }

  /** Cortada a medias, una contestación obligatoria constaría como dada sin haber salido (DOR-03). */
  async onApplicationShutdown(): Promise<void> {
    await this.running;
  }
}
