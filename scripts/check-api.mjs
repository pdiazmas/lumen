// Las apps ya repartidas siguen hablando con el servidor de hoy: tienen que poder leer lo que contesta y
// él tiene que aceptar lo que mandan (VER-01). `docs/api/repartidas.txt` lleva el commit de cada app
// instalada en un móvil; su contrato se lee de ahí. Una versión que ya no se usa se quita de la lista.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CONTRACT = 'docs/api/openapi.json';
/** Listas en las que la app salta los valores que no conoce (`knownOnly`): añadir uno no rompe nada. */
const OPEN_LISTS = [/^GET \/v1\/notices .*\.kind$/, /^GET \/v1\/moderation .*\.target$/];
/**
 * Lo retirado a propósito que la app repartida sabe no encontrar. `/v1/push-link` (D-293): si no
 * contesta, 701f31e no enseña esa parte de Ajustes. Se quita de aquí al repartir una app sin ella.
 */
const RETIRED = [/^\/v1\/push-link(\/claim)?$/];

const types = (schema) => [schema.type ?? []].flat();
const isSubtype = (type, accepted) =>
  accepted.includes(type) || (type === 'integer' && accepted.includes('number'));

/** Qué impide que quien espera `reader` acepte cualquier cosa hecha según `writer`. */
function mismatches(writer, reader, at, { extraKeys }) {
  if (!reader) return [];
  if (!writer) return [`${at}: se esperaba un cuerpo y ya no lo hay`];
  const inside = (from, to, where) => mismatches(from, to, where, { extraKeys });
  const options = writer.anyOf ?? writer.oneOf;
  if (options) return options.flatMap((option) => inside(option, reader, at));
  const accepted = reader.anyOf ?? reader.oneOf;
  if (accepted) {
    const tries = accepted.map((option) => inside(writer, option, at));
    return tries.reduce((best, found) => (found.length < best.length ? found : best));
  }
  const found = [];
  const expected = types(reader);
  if (expected.length && types(writer).some((type) => !isSubtype(type, expected)))
    found.push(`${at}: ahora es ${types(writer)} y se esperaba ${expected}`);
  const known = reader.enum ?? (reader.const === undefined ? null : [reader.const]);
  const values = writer.enum ?? (writer.const === undefined ? [] : [writer.const]);
  for (const value of values)
    if (known && !known.includes(value) && !OPEN_LISTS.some((list) => list.test(at)))
      found.push(`${at}: valor nuevo «${value}»`);
  for (const key of reader.required ?? [])
    if (!writer.required?.includes(key)) found.push(`${at}.${key}: hace falta y puede no estar`);
  if (known && !values.length) found.push(`${at}: era una lista cerrada y ya no`);
  for (const limit of ['maxLength', 'maximum', 'maxItems'])
    if (limit in reader && !(writer[limit] <= reader[limit]))
      found.push(`${at}: ${limit} distinto`);
  for (const limit of ['minLength', 'minimum', 'minItems'])
    if (limit in reader && !(writer[limit] >= reader[limit]))
      found.push(`${at}: ${limit} distinto`);
  for (const shape of ['pattern', 'format'])
    if (reader[shape] && writer[shape] !== reader[shape]) found.push(`${at}: ${shape} distinto`);
  for (const [key, schema] of Object.entries(writer.properties ?? {})) {
    const other = reader.properties?.[key];
    if (other) found.push(...inside(schema, other, `${at}.${key}`));
    else if (reader.properties && !extraKeys) found.push(`${at}.${key}: campo que no se admite`);
  }
  if (writer.items && reader.items) found.push(...inside(writer.items, reader.items, `${at}[]`));
  return found;
}

const jsonOf = (part) => part?.content?.['application/json']?.schema;
const answerOf = ({ responses }) =>
  jsonOf(Object.entries(responses).find(([status]) => status.startsWith('2'))?.[1]);

/** Lo que rompería el servidor de `today` a una app hecha con el contrato `app`. */
export function breaks(app, today) {
  return Object.entries(app.paths)
    .filter(([path]) => !path.startsWith('/v1/admin')) // El panel se despliega con el servidor.
    .filter(([path]) => today.paths[path] || !RETIRED.some((retired) => retired.test(path)))
    .flatMap(([path, methods]) =>
      Object.entries(methods).flatMap(([method, before]) => {
        const at = `${method.toUpperCase()} ${path}`;
        const now = today.paths[path]?.[method];
        if (!now) return [`${at}: ya no existe`];
        const params = (now.parameters ?? []).flatMap((p) => {
          const old = before.parameters?.find((q) => q.in === p.in && q.name === p.name);
          if (!old) return p.required ? [`${at}: hace falta ${p.name}`] : [];
          return [
            ...(p.required && !old.required ? [`${at}: ${p.name} ahora es obligatorio`] : []),
            ...mismatches(old.schema, p.schema, `${at} ?${p.name}`, { extraKeys: false }),
          ];
        });
        const gone = (before.parameters ?? [])
          .filter((p) => !now.parameters?.some((q) => q.in === p.in && q.name === p.name))
          .map((p) => `${at}: ya no se admite ${p.name}`);
        return [
          ...params,
          ...gone,
          ...mismatches(answerOf(now), answerOf(before), `${at} →`, { extraKeys: true }),
          ...mismatches(jsonOf(before.requestBody), jsonOf(now.requestBody), `${at} ←`, {
            extraKeys: false,
          }),
        ];
      }),
    );
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const today = JSON.parse(readFileSync(CONTRACT, 'utf8'));
  const commits = readFileSync('docs/api/repartidas.txt', 'utf8').match(/^[0-9a-f]{40}/gm) ?? [];
  const problems = commits.flatMap((commit) => {
    const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
    const app = JSON.parse(execFileSync('git', ['show', `${commit}:${CONTRACT}`], options));
    return breaks(app, today).map((problem) => `${commit.slice(0, 7)} · ${problem}`);
  });
  if (problems.length) {
    console.error(
      `Las apps ya instaladas no entenderían este servidor:\n  ${problems.join('\n  ')}`,
    );
    process.exit(1);
  }
  console.log(
    commits.length
      ? `El contrato vale para las ${commits.length} apps repartidas.`
      : 'No hay apps apuntadas en docs/api/repartidas.txt: no se ha comparado nada.',
  );
}
