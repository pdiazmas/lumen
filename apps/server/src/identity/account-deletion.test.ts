import type { Identity } from '@lumen/identity';
import { Logger } from '@nestjs/common';
import { AccountDeletion } from './account-deletion';

function setup() {
  const steps: string[] = [];
  const open = new Set<string>();
  const privacy = {
    beginDeletion: async (id: string) => void (steps.push('cerrar'), open.add(id)),
    pendingDeletions: async () => [...open],
    deleteAccount: async (id: string) => void (steps.push('borrar'), open.delete(id)),
  };
  const gate = jest.fn(async () => void steps.push('puerta'));
  const purge = jest.fn(async () => void steps.push('purga'));
  const identity = { privacy } as unknown as Identity;
  return { steps, open, gate, purge, deletion: new AccountDeletion(identity, [gate], [purge]) };
}

describe('baja de la cuenta (NUC-17)', () => {
  test('primero lo que puede negarla y la cuenta al final', async () => {
    const { deletion, steps } = setup();
    await deletion.request('a');
    expect(steps).toEqual(['puerta', 'cerrar', 'purga', 'borrar']);
  });

  test('si algo la niega, la cuenta sigue como estaba', async () => {
    const { deletion, gate, steps, open } = setup();
    gate.mockRejectedValueOnce(new Error('queda saldo'));
    await expect(deletion.request('a')).rejects.toThrow('queda saldo');
    expect(steps).toEqual([]);
    expect(open.size).toBe(0);
  });

  test('si un módulo falla, queda en marcha y la siguiente pasada la termina', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { deletion, purge, open } = setup();
    purge.mockRejectedValueOnce(new Error('base caída'));
    await deletion.request('a');
    expect(open.has('a')).toBe(true);
    await deletion.resume();
    expect(open.size).toBe(0);
    expect(purge).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});
