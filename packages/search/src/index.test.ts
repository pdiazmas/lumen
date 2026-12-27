import { PgDialect, pgTable, text } from 'drizzle-orm/pg-core';
import { containsWords, escapeLike } from './index';

const { name, city } = pgTable('people', { name: text('name'), city: text('city') });
const params = (query: string) =>
  new PgDialect()
    .sqlToQuery(containsWords(name, query)!)
    .params.filter((param) => String(param).startsWith('%'));

test('una condición por palabra, sin contar los espacios de más', () => {
  expect(params('  Laia  Giró ')).toEqual(['%Laia%', '%Giró%']);
});

test('los comodines que se escriben se buscan tal cual', () => {
  expect(escapeLike('100%_\\')).toBe('100\\%\\_\\\\');
  expect(params('100%')).toEqual(['%100\\%%']);
});

test('cada palabra puede estar en una columna distinta', () => {
  const { sql } = new PgDialect().sqlToQuery(containsWords([name, city], 'Laia Reus')!);
  expect(sql.match(/ or /g)).toHaveLength(2);
  expect(sql.match(/ and /g)).toHaveLength(1);
});

test('sin palabras no hay condición', () => {
  expect(containsWords(name, '   ')).toBeUndefined();
});

test('ni tildes ni mayúsculas cuentan, ni en lo guardado ni en lo que se busca', () => {
  const { sql } = new PgDialect().sqlToQuery(containsWords(name, 'giro')!);
  expect(sql).toMatch(/^translate\(lower\("people"\."name"\), .+ like translate\(lower\(\$\d\), /);
  // Las dos tablas van escritas en la consulta: así la misma cuenta vale para una columna calculada.
  const [accented, plain] = [...sql.matchAll(/'((?:[^']|'')+)'/g)].map(([, table]) =>
    table!.replaceAll("''", "'"),
  ) as [string, string];
  expect(accented).toHaveLength(plain.length);
  const fold = (value: string) =>
    [...value.toLowerCase()].map((c) => plain[accented.indexOf(c)] ?? c).join('');
  expect(fold('Giró, L’Àngel, Muñoz')).toBe("giro, l'angel, munoz");
});
