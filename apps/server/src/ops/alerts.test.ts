import type { MessageSender } from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import { closeTestStaff, createTestStaff } from '@lumen/staff/testing';
import { TaskAlerts } from './alerts';
import { TaskRunner } from './tasks';

afterAll(closeTestStaff);

async function alerts() {
  const { staff } = await createTestStaff();
  const send = jest.fn<Promise<void>, Parameters<MessageSender['send']>>(async () => undefined);
  const wake = () =>
    new TaskAlerts(staff.outages, { channels: ['email'], send }, 'equipo@example.com');
  return { send, wake };
}

test('una avería se avisa una vez, también si el servidor se reinicia, y otra si vuelve a pasar', async () => {
  const { send, wake } = await alerts();
  await wake().after(['fotos'], ['conciliación']);
  await wake().after(['fotos'], ['conciliación']);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(
    { channel: 'email', address: 'equipo@example.com' },
    'task_failing',
    { tasks: 'conciliación' },
  );
  await wake().after(['conciliación'], []);
  await wake().after([], ['conciliación']);
  expect(send).toHaveBeenCalledTimes(2);
});

test('si el correo no sale, no se da por avisada', async () => {
  const { send, wake } = await alerts();
  send.mockRejectedValueOnce(new Error('sin correo'));
  await wake().after([], ['pagos']);
  await wake().after([], ['pagos']);
  expect(send).toHaveBeenCalledTimes(2);
});

test('un corte que se arregla al repetir no avisa; si sigue, avisa tras el último intento', async () => {
  jest.useFakeTimers();
  const passes: [readonly string[], readonly string[]][] = [];
  let answers = 0;
  new TaskRunner(new FlagService([])).start(
    [
      ['pasajera', async () => ((answers += 1) < 2 ? Promise.reject(new Error('corte')) : null)],
      ['averiada', async () => Promise.reject(new Error('rota'))],
    ],
    3_600_000,
    async (passed, failed) => void passes.push([passed, failed]),
  );
  await jest.advanceTimersByTimeAsync(601_000);
  jest.useRealTimers();
  expect(passes).toEqual([
    [[], []],
    [['pasajera'], []],
    [[], ['averiada']],
  ]);
});
