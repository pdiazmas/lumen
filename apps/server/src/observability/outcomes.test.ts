import { closeTestStaff, createTestStaff } from '@lumen/staff/testing';
import { Outcomes, rememberOutcomes } from './outcomes';

afterAll(closeTestStaff);

test('un correo averiado sigue averiado al despertar el servidor, hasta que uno sale (DOR-07)', async () => {
  const { staff } = await createTestStaff();
  const wake = async () => {
    const outcomes = new Outcomes();
    outcomes.expect('email');
    await rememberOutcomes(outcomes, staff);
    return outcomes;
  };
  const failing = (outcomes: Outcomes) => outcomes.list().map((one) => one.failing);
  const saved = (n: number) => waitUntil(async () => (await staff.outages.list()).length === n);

  const before = await wake();
  expect(failing(before)).toEqual([false]);
  before.failed('email');
  await saved(1);
  const after = await wake();
  expect(failing(after)).toEqual([true]);
  after.ok('email');
  await saved(0);
  expect(failing(await wake())).toEqual([false]);
  // Una avería de algo que ya no se usa no sale.
  await staff.outages.open('sms', new Date());
  expect(failing(await wake())).toEqual([false]);
});

test('si no se pudo leer al despertar, el primer envío bueno la da por arreglada (RED10-08)', async () => {
  const { staff } = await createTestStaff();
  await staff.outages.open('email', new Date());
  const { list } = staff.outages;
  staff.outages.list = () => Promise.reject(new Error('sin base'));
  const outcomes = new Outcomes();
  outcomes.expect('email');
  await rememberOutcomes(outcomes, staff);
  staff.outages.list = list;
  outcomes.ok('email');
  await waitUntil(async () => (await staff.outages.list()).length === 0);
});

async function waitUntil(met: () => Promise<boolean>): Promise<void> {
  while (!(await met())) await new Promise((resolve) => setTimeout(resolve, 5));
}
