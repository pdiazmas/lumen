import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { i18n } from '@/shell/i18n';

const SRC = join(__dirname, '..');
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
  (file) => /\.tsx?$/.test(file) && !file.includes('__tests__'),
);

test('todo texto que pide la app existe: si no, se vería su clave en la pantalla', () => {
  const missing = sources.flatMap((file) =>
    [...readFileSync(join(SRC, file), 'utf8').matchAll(/\bt\(\s*'([\w.]+)'/g)]
      .map(([, key]) => key!)
      .filter((key) => !i18n.exists(key) && !i18n.exists(key, { count: 2 }))
      .map((key) => `${file}: ${key}`),
  );
  expect(missing).toEqual([]);
});
