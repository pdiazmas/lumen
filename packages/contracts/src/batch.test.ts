import { Readable } from 'node:stream';
import { eachOrFail, putFiles } from './batch';
import type { BlobStore } from './storage';

test('un fallo no deja sin intentar a los demás, salvo que quien contesta esté caído (CIC-02)', async () => {
  const tried: number[] = [];
  const failing = (error: Error) => (n: number) => {
    tried.push(n);
    return n === 1 ? Promise.reject(error) : Promise.resolve();
  };
  await expect(eachOrFail([1, 2, 3], failing(new Error('roto')))).rejects.toThrow(
    'Han fallado 1 de 3',
  );
  expect(tried.splice(0)).toEqual([1, 2, 3]);
  const timeout = Object.assign(new Error('sin respuesta'), { name: 'TimeoutError' });
  await expect(eachOrFail([1, 2, 3], failing(timeout))).rejects.toThrow('Han fallado 1 de 3');
  expect(tried.splice(0)).toEqual([1]);
  // De dos en dos, la pareja del que falla por tiempo ya estaba en marcha.
  await expect(eachOrFail([1, 2, 3], failing(timeout), 2)).rejects.toThrow('Han fallado 1 de 3');
  expect(tried).toEqual([1, 2]);
});

test('lo que se sube a una fila que ya no está no se queda en el almacén (RED10-03)', async () => {
  const stored = new Set<string>();
  const blobs = {
    put: async (key: string) => (stored.add(key), 3),
    delete: async (key: string) => void stored.delete(key),
  } as unknown as BlobStore;
  const files = ['foto', 'miniatura'].map((key) => ({
    key,
    body: Readable.from('abc'),
    maxBytes: 9,
  }));
  await putFiles(blobs, files, async (sizes) => sizes);
  expect([...stored]).toEqual(['foto', 'miniatura']);
  await expect(putFiles(blobs, files, async () => [])).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(stored.size).toBe(0);
});
