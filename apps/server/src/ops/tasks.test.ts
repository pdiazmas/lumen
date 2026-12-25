import { FlagService } from '@lumen/flags';
import { metricsRegistry } from '../observability/metrics';
import { taskOutcomes } from '../observability/outcomes';
import { checkSpace, runTasks, scheduleTasks, type Task } from './tasks';

const flags = new FlagService(['citas', 'banco']);

test('una tarea que falla se cuenta y no frena a las demás (ROB-06)', async () => {
  const done: string[] = [];
  const tasks: Task[] = [
    ['primera', async () => done.push('primera')],
    ['averiada', async () => Promise.reject(new Error('sin tabla'))],
    ['última', async () => done.push('última')],
  ];
  await runTasks(tasks, flags);
  expect(done).toEqual(['primera', 'última']);
  const metrics = await metricsRegistry.metrics();
  expect(metrics).toContain('lumen_tasks_failed_total{task="averiada"} 1');
  expect(metrics).toContain('lumen_task_failing{task="averiada"} 1');
  expect(metrics).toContain('lumen_task_failing{task="última"} 0');
  const failing = taskOutcomes.list().filter((task) => task.failing);
  expect(failing).toMatchObject([{ name: 'averiada', okAt: null }]);
});

test('la tarea de un pilar en pausa espera a que vuelva (D-184)', async () => {
  const done: string[] = [];
  const tasks: Task[] = [
    ['pagos', async () => done.push('pagos'), 'banco'],
    ['fotos', async () => done.push('fotos'), 'citas'],
  ];
  flags.pause(['banco']);
  await runTasks(tasks, flags);
  expect(done).toEqual(['fotos']);
  flags.pause([]);
  await runTasks(tasks, flags);
  expect(done).toEqual(['fotos', 'pagos', 'fotos']);
});

test('si se pausa su pilar, una tarea que fallaba deja de contar como averiada o parada (RES-03)', async () => {
  const tasks: Task[] = [['recibos', async () => Promise.reject(new Error('caída')), 'banco']];
  await runTasks(tasks, flags);
  const seen = async () => ({
    series: (await metricsRegistry.metrics()).includes('lumen_task_failing{task="recibos"}'),
    failing: taskOutcomes.list().some((task) => task.name === 'recibos' && task.failing),
  });
  expect(await seen()).toEqual({ series: true, failing: true });
  flags.pause(['banco']);
  await runTasks(tasks, flags);
  expect(await seen()).toEqual({ series: false, failing: false });
  flags.pause([]);
});

test('una tarea atascada desde el arranque ya tiene hora para las alertas (VIG-07)', async () => {
  scheduleTasks([['atascada', () => new Promise(() => {})]], 3_600_000, flags);
  expect(await metricsRegistry.metrics()).toMatch(
    /lumen_task_last_success_seconds\{task="atascada"\} \d{10}/,
  );
  expect(taskOutcomes.list().at(-1)).toEqual({
    name: 'atascada',
    okAt: null,
    failedAt: null,
    failing: false,
    ms: null,
  });
});

test('sin sitio para mucho más, la tarea del espacio falla para que se vea (SIM-07)', async () => {
  const sizes = async () => [
    { name: 'lumen_social', bytes: 60 },
    { name: 'lumen_ledger', bytes: 25 },
    { name: 'lumen_citas', bytes: null },
  ];
  await expect(checkSpace(100, sizes)).rejects.toThrow('85 %');
  await expect(checkSpace(110, sizes)).resolves.toBeUndefined();
  await expect(checkSpace(null, sizes)).resolves.toBeUndefined();
});
