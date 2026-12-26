import { FlagService } from '@lumen/flags';
import { metricsRegistry } from '../observability/metrics';
import { taskOutcomes } from '../observability/outcomes';
import { checkSpace, runTasks, TaskRunner, type Task } from './tasks';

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
  new TaskRunner(flags).start([['atascada', () => new Promise(() => {})]], 3_600_000);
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

test('la que falla al despertar se repite a los dos y a los diez minutos, y las demás no (DOR-08)', async () => {
  jest.useFakeTimers();
  const done: string[] = [];
  let answers = 0;
  new TaskRunner(flags).start(
    [
      ['pagos', async () => ((answers += 1) < 3 ? Promise.reject(new Error('corte')) : undefined)],
      ['limpieza', async () => done.push('limpieza')],
    ],
    3_600_000,
  );
  await jest.advanceTimersByTimeAsync(119_000);
  expect(answers).toBe(1);
  await jest.advanceTimersByTimeAsync(2_000);
  expect(answers).toBe(2);
  await jest.advanceTimersByTimeAsync(480_000);
  expect(answers).toBe(3);
  expect(done).toEqual(['limpieza']);
  jest.useRealTimers();
});

test('al parar se acaba la tarea a medias y no se empieza otra (DOR-03)', async () => {
  const done: string[] = [];
  let finish = () => {};
  const runner = new TaskRunner(flags);
  runner.start(
    [
      ['correo', () => new Promise<void>((resolve) => (finish = resolve))],
      ['siguiente', async () => done.push('siguiente')],
    ],
    3_600_000,
  );
  runner.onModuleDestroy();
  const stopped = runner.onApplicationShutdown().then(() => done.push('parado'));
  await new Promise((resolve) => setImmediate(resolve));
  expect(done).toEqual([]);
  finish();
  await stopped;
  expect(done).toEqual(['parado']);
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
