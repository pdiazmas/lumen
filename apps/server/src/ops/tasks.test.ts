import { metricsRegistry } from '../observability/metrics';
import { runTasks } from './tasks';

test('una tarea que falla se cuenta y no frena a las demás (ROB-06)', async () => {
  const done: string[] = [];
  await runTasks([
    ['primera', async () => done.push('primera')],
    ['averiada', async () => Promise.reject(new Error('sin tabla'))],
    ['última', async () => done.push('última')],
  ]);
  expect(done).toEqual(['primera', 'última']);
  expect(await metricsRegistry.metrics()).toContain('lumen_tasks_failed_total{task="averiada"} 1');
});
