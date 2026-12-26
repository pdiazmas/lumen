import { createQueue, MediaUnavailableError } from '../queue';

const deferred = () => {
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  return { done, finish };
};

describe('cola de recodificación (REN-01)', () => {
  test('hace un trabajo cada vez, también si el anterior falla', async () => {
    const queue = createQueue(5);
    const first = deferred();
    const started: string[] = [];
    const a = queue(async () => {
      started.push('a');
      await first.done;
      throw new Error('dañado');
    });
    const b = queue(async () => started.push('b'));
    await new Promise((resolve) => setImmediate(resolve));
    expect(started).toEqual(['a']);
    first.finish();
    await expect(a).rejects.toThrow('dañado');
    await b;
    expect(started).toEqual(['a', 'b']);
  });

  test('llena, rechaza al momento; al vaciarse, vuelve a admitir', async () => {
    const queue = createQueue(1);
    const first = deferred();
    const running = queue(() => first.done);
    const waiting = queue(async () => 'hecho');
    await expect(queue(async () => null)).rejects.toBeInstanceOf(MediaUnavailableError);
    first.finish();
    await running;
    expect(await waiting).toBe('hecho');
    expect(await queue(async () => 'otro')).toBe('otro');
  });
});
