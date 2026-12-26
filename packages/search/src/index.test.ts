import { PgDialect, pgTable, text } from 'drizzle-orm/pg-core';
import { containsWords, escapeLike } from './index';

const { name } = pgTable('people', { name: text('name') });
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

test('sin palabras no hay condición', () => {
  expect(containsWords(name, '   ')).toBeUndefined();
});
