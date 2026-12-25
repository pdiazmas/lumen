import { argon2, randomBytes, timingSafeEqual, type Argon2Parameters } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(argon2);
const PASSES = 3;
/** 64 MB: por encima del mínimo de OWASP y asumible en un servidor de 512 MB (PEQ-02). */
const MEMORY_KIB = 65_536;
const CURRENT = `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=1$`;
const STORED = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w+/]+)\$([\w+/]+)$/;

/** De una en una: varias a la vez suman su memoria. */
let last: Promise<unknown> = Promise.resolve();
function inTurn(parameters: Argon2Parameters): Promise<Buffer> {
  const run = last.then(() => derive('argon2id', parameters));
  last = run.catch(() => undefined);
  return run;
}

const encoded = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');

/**
 * Contraseñas en el servidor (NUC-04), con el formato de libsodium. Se calculan fuera del hilo
 * principal y devuelven la memoria al acabar; la de WebAssembly no encoge nunca.
 */
export async function hashServerPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const tag = await inTurn({
    message: password,
    nonce,
    memory: MEMORY_KIB,
    passes: PASSES,
    parallelism: 1,
    tagLength: 32,
  });
  return `${CURRENT}${encoded(nonce)}$${encoded(tag)}`;
}

/** Comprueba una contraseña con los parámetros con los que se guardó. Mal formada, no vale. */
export async function verifyServerPassword(stored: string, password: string): Promise<boolean> {
  const [, memory, passes, parallelism, nonce, tag] = STORED.exec(stored) ?? [];
  if (!nonce || !tag) return false;
  const expected = Buffer.from(tag, 'base64');
  const actual = await inTurn({
    message: password,
    nonce: Buffer.from(nonce, 'base64'),
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    tagLength: expected.length,
  });
  return timingSafeEqual(actual, expected);
}

/** Guardada con otros parámetros: conviene volver a guardarla en cuanto se escriba bien. */
export const isOutdated = (stored: string) => !stored.startsWith(CURRENT);
