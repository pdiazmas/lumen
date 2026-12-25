import { FlagService } from '@lumen/flags';
import { metricsRegistry } from '../observability/metrics';
import { runTasks, type Task } from './tasks';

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
  expect(await metricsRegistry.metrics()).toContain('lumen_tasks_failed_total{task="averiada"} 1');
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
