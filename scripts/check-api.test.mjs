import assert from 'node:assert/strict';
import { test } from 'node:test';
import { breaks } from './check-api.mjs';

const json = (schema) => ({ content: { 'application/json': { schema } } });
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
});
const text = { type: 'string' };
/** Un contrato con una ruta que contesta `answer` y recibe `body`. */
const contract = (answer, body = object({ text })) => ({
  paths: { '/v1/cosa': { post: { requestBody: json(body), responses: { 200: json(answer) } } } },
});

const before = contract(object({ id: text, kind: { type: 'string', enum: ['a', 'b'] } }));

test('lo que la app no necesita no rompe nada: un campo de más en la respuesta', () => {
  const kind = { type: 'string', enum: ['a'] };
  assert.deepEqual(breaks(before, contract(object({ id: text, kind, extra: text }))), []);
});

test('una respuesta que la app no sabría leer se ve', () => {
  const kind = { type: 'string', enum: ['a', 'b', 'c'] };
  assert.match(breaks(before, contract(object({ id: text, kind })))[0], /valor nuevo «c»/);
  assert.match(breaks(before, contract(object({ id: text })))[0], /kind: hace falta/);
  const nullable = { anyOf: [text, { type: 'null' }] };
  const list = breaks(before, contract(object({ id: nullable, kind: { const: 'a' } })));
  assert.match(list[0], /id: ahora es null/);
});

test('una petición que el servidor ya no aceptaría se ve, y una ruta quitada también', () => {
  const answer = before.paths['/v1/cosa'].post.responses[200].content['application/json'].schema;
  assert.match(breaks(before, contract(answer, object({ text, id: text })))[0], /id: hace falta/);
  assert.match(breaks(before, contract(answer, object({})))[0], /text: campo que no se admite/);
  assert.match(breaks(before, { paths: {} })[0], /ya no existe/);
});
