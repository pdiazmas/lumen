import type { Identity } from '@lumen/identity';
import { AccountDeletion } from './account-deletion';

const [RICH, POOR] = ['con-dinero', 'sin-dinero'];

/** Identidad de mentira: qué cuentas quedan y qué bajas constan como empezadas. */
function deletionOf(purge: (accountId: string) => Promise<void>) {
  const accounts = new Set([RICH!, POOR!]);
  const started = new Set<string>();
  const privacy = {
    deletionStarted: async (id: string) => void started.add(id),
    deletionEnded: async (id: string) => void started.delete(id),
    deletionsToRepeat: async () => [...started].filter((id) => accounts.has(id)),
    deleteAccount: async (id: string) => void accounts.delete(id),
  };
  const identity = { privacy } as unknown as Identity;
  return { accounts, started, deletion: new AccountDeletion(identity, [purge]) };
}

test('una baja que se quedó a medias al pararse el servidor la acaba la tarea (DOR-06)', async () => {
  let stopped = true;
  const { accounts, started, deletion } = deletionOf(() =>
    stopped ? new Promise(() => {}) : Promise.resolve(),
  );
  void deletion.run(POOR!);
  await new Promise((resolve) => setImmediate(resolve));
  expect([...started]).toEqual([POOR]);
  stopped = false;
  await deletion.repeat();
  expect([...accounts]).toEqual([RICH]);
  expect(started.size).toBe(0);
});

test('la que no se puede repetir no frena a las demás; la que se niega a quien la pide no se repite (REP9-02)', async () => {
  const { accounts, started, deletion } = deletionOf(async (id) => {
    if (id === RICH) throw new Error('BALANCE_REMAINING');
  });
  await expect(deletion.run(RICH!)).rejects.toThrow('BALANCE_REMAINING');
  expect(started.size).toBe(0);
  for (const id of [RICH, POOR]) started.add(id!);
  await expect(deletion.repeat()).rejects.toThrow('Quedan 1');
  expect([...accounts]).toEqual([RICH]);
  expect([...started]).toEqual([RICH]);
});
