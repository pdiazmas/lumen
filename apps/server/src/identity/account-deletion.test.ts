import type { Identity } from '@lumen/identity';
import { AccountDeletion } from './account-deletion';

const [RICH, POOR] = ['con-dinero', 'sin-dinero'];

type Step = (accountId: string) => Promise<void>;
interface Steps {
  settle: Step;
  purge: Step;
}

/** Identidad de mentira: qué cuentas quedan y qué bajas constan como empezadas. */
function deletionOf({ settle = async () => {}, purge = async () => {} }: Partial<Steps>) {
  const accounts = new Set([RICH!, POOR!]);
  const started = new Set<string>();
  const privacy = {
    deletionStarted: async (id: string) => void started.add(id),
    deletionEnded: async (id: string) => void started.delete(id),
    deletionsToRepeat: async () => [...started],
    deleteAccount: async (id: string) => void accounts.delete(id),
  };
  const identity = { privacy } as unknown as Identity;
  return { accounts, started, deletion: new AccountDeletion(identity, [settle], [purge]) };
}

test('una baja que se quedó a medias al pararse el servidor la acaba la tarea (DOR-06)', async () => {
  let stopped = true;
  const { accounts, started, deletion } = deletionOf({
    purge: () => (stopped ? new Promise(() => {}) : Promise.resolve()),
  });
  void deletion.run(POOR!);
  await new Promise((resolve) => setImmediate(resolve));
  expect([...started]).toEqual([POOR]);
  stopped = false;
  await deletion.repeat();
  expect([...accounts]).toEqual([RICH]);
  expect(started.size).toBe(0);
});

test('la que no se puede repetir no frena a las demás; la que se niega a quien la pide no se repite (REP9-02)', async () => {
  const { accounts, started, deletion } = deletionOf({
    settle: async (id) => {
      // Aún no consta: si el servidor se para aquí, no se cumple sola semanas después (RED10-02).
      if (id === RICH && !started.has(id)) throw new Error('BALANCE_REMAINING');
      if (id === RICH) throw new Error('ha vuelto con dinero');
    },
  });
  const closeSessions = jest.fn(async () => {});
  await expect(deletion.run(RICH!, closeSessions)).rejects.toThrow('BALANCE_REMAINING');
  expect(closeSessions).not.toHaveBeenCalled();
  expect(started.size).toBe(0);
  for (const id of [RICH, POOR]) started.add(id!);
  await expect(deletion.repeat()).rejects.toThrow('Quedan 1');
  expect([...accounts]).toEqual([RICH]);
  expect([...started]).toEqual([RICH]);
});

test('de la que ya no tiene cuenta se limpia lo que quede y deja de constar (RED10-06)', async () => {
  const purged: string[] = [];
  const { started, deletion } = deletionOf({ purge: async (id) => void purged.push(id) });
  started.add('ya-borrada');
  await deletion.repeat();
  expect(purged).toContain('ya-borrada');
  expect(started.size).toBe(0);
});
