import { LumenError } from '@lumen/contracts';
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

const PASSES = 3;
const MEMORY_KIB = 262_144;
const TAG_BYTES = 32;
const SALT_BYTES = 16;
/** Topes al leer lo guardado: un registro alterado no puede pedir más memoria o tiempo. */
const PASSES_MAX = 10;
/** Cálculos en espera antes de pedir que se vuelva a intentar. */
const WAITING_MAX = 20;

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=1\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

let tail: Promise<unknown> = Promise.resolve();
let waiting = 0;

/** De uno en uno: cada cálculo ocupa 256 MB y el servidor va justo de memoria. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (waiting >= WAITING_MAX) return Promise.reject(new LumenError('RATE_LIMITED'));
  waiting++;
  const run = tail.then(work).finally(() => waiting--);
  tail = run.catch(() => undefined);
  return run;
}

interface Cost {
  memory: number;
  passes: number;
  tagLength: number;
}

function derive(password: string, nonce: Buffer, cost: Cost): Promise<Buffer> {
  const params = { ...cost, nonce, parallelism: 1, message: Buffer.from(password, 'utf8') };
  return new Promise((resolve, reject) =>
    argon2('argon2id', params, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

const unpadded = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');

/**
 * Huella Argon2id de una contraseña, fuera del hilo principal (EST-107): con libsodium cada cálculo
 * paraba el servidor entero. El formato es el mismo, así que las huellas anteriores siguen valiendo.
 */
export function hashPassword(password: string): Promise<string> {
  return inTurn(async () => {
    const salt = randomBytes(SALT_BYTES);
    const cost = { memory: MEMORY_KIB, passes: PASSES, tagLength: TAG_BYTES };
    const tag = await derive(password, salt, cost);
    return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=1$${unpadded(salt)}$${unpadded(tag)}`;
  });
}

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  const [, m, t, salt, tag] = PHC.exec(stored) ?? [];
  if (!salt || !tag) return false;
  const [memory, passes] = [Number(m), Number(t)];
  if (memory > MEMORY_KIB || passes > PASSES_MAX) return false;
  const expected = Buffer.from(tag, 'base64');
  const cost = { memory, passes, tagLength: expected.length };
  return inTurn(async () =>
    timingSafeEqual(await derive(password, Buffer.from(salt, 'base64'), cost), expected),
  );
}
