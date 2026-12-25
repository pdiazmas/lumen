import { eachOrFail } from './batch';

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
