import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import {
  decrypt,
  deriveKeyFromPassphrase,
  deriveSubkey,
  encrypt,
  equalConstantTime,
  generateKey,
  hash,
  hashPassword,
  initCrypto,
  joinSealed,
  keyedDigest,
  packSealed,
  passphraseSalt,
  pseudonymize,
  randomBytes,
  randomToken,
  splitSealed,
  unpackSealed,
  uuidv7,
  verifyPassword,
} from './index';

const enc = new TextEncoder();
const dec = new TextDecoder();

describe('libsodium', () => {
  before(() => initCrypto());

  test('cifra y descifra con contexto autenticado', () => {
    const key = generateKey();
    const sealed = encrypt(key, enc.encode('orientación: privada'), 'user:1|citas.orientacion');
    assert.equal(
      dec.decode(decrypt(key, sealed, 'user:1|citas.orientacion')),
      'orientación: privada',
    );
  });

  test('un cifrado no se puede mover a otro registro ni descifrar con otra clave', () => {
    const key = generateKey();
    const sealed = encrypt(key, enc.encode('dato'), 'user:1');
    assert.throws(() => decrypt(key, sealed, 'user:2'), /No se ha podido descifrar/);
    assert.throws(() => decrypt(generateKey(), sealed, 'user:1'), /No se ha podido descifrar/);
  });

  test('detecta manipulación del texto cifrado', () => {
    const key = generateKey();
    const sealed = encrypt(key, enc.encode('dato'));
    sealed.ciphertext[0]! ^= 1;
    assert.throws(() => decrypt(key, sealed));
  });

  test('nonce distinto en cada cifrado', () => {
    const key = generateKey();
    const a = encrypt(key, enc.encode('x'));
    const b = encrypt(key, enc.encode('x'));
    assert.equal(equalConstantTime(a.nonce, b.nonce), false);
  });

  test('empaqueta en una sola columna', () => {
    const key = generateKey();
    const packed = packSealed(encrypt(key, enc.encode('hola')));
    assert.equal(dec.decode(decrypt(key, unpackSealed(packed))), 'hola');
  });

  test('el empaquetado es base64url sin relleno, como el que ya hay guardado', () => {
    const sealed = { nonce: new Uint8Array([0xfb, 0xff]), ciphertext: new Uint8Array([0xbf]) };
    assert.equal(packSealed(sealed), '-_-_');
    assert.deepEqual(unpackSealed(`${'A'.repeat(32)}-_8`).ciphertext, new Uint8Array([0xfb, 0xff]));
    assert.throws(() => unpackSealed('a=b'));
  });

  test('junta nonce y texto cifrado en un solo bloque binario', () => {
    const key = generateKey();
    const raw = joinSealed(encrypt(key, enc.encode('foto'), 'media:1'));
    assert.equal(dec.decode(decrypt(key, splitSealed(raw), 'media:1')), 'foto');
    assert.throws(() => decrypt(key, splitSealed(raw), 'media:2'), /No se ha podido descifrar/);
    assert.throws(() => splitSealed(raw.subarray(0, 10)), /Dato cifrado no válido/);
  });

  test('rechaza claves fijas o de tamaño incorrecto', () => {
    assert.throws(() => encrypt(new Uint8Array(32), enc.encode('x')), /Clave no válida/);
    assert.throws(() => encrypt(new Uint8Array(16).fill(1), enc.encode('x')), /Clave no válida/);
  });

  test('seudónimos estables y distintos por clave', () => {
    const k1 = generateKey();
    assert.equal(pseudonymize('user-1', k1), pseudonymize('user-1', k1));
    assert.notEqual(pseudonymize('user-1', k1), pseudonymize('user-1', generateKey()));
    assert.equal(hash('a').length, 32);
  });

  test('subclaves independientes', () => {
    const master = generateKey();
    assert.equal(
      equalConstantTime(deriveSubkey(master, 1, 'citas___'), deriveSubkey(master, 2, 'citas___')),
      false,
    );
    assert.throws(() => deriveSubkey(master, 1, 'corto'));
  });

  test('Argon2id para la copia cifrada', () => {
    const salt = passphraseSalt();
    const a = deriveKeyFromPassphrase('frase larga de prueba', salt);
    assert.equal(
      equalConstantTime(a, deriveKeyFromPassphrase('frase larga de prueba', salt)),
      true,
    );
    assert.equal(equalConstantTime(a, deriveKeyFromPassphrase('otra frase', salt)), false);
  });

  test('bytes aleatorios con límites', () => {
    assert.equal(randomBytes(16).length, 16);
    assert.throws(() => randomBytes(0));
  });

  test('contraseñas con Argon2id', () => {
    const stored = hashPassword('lleida-2026-segura');
    assert.match(stored, /^\$argon2id\$/);
    assert.equal(verifyPassword(stored, 'lleida-2026-segura'), true);
    assert.equal(verifyPassword(stored, 'otra-contraseña-1'), false);
    assert.equal(verifyPassword('basura', 'x'), false);
  });

  test('tokens aleatorios y huellas con clave', () => {
    const a = randomToken();
    assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(a, randomToken());
    const key = generateKey();
    assert.equal(keyedDigest(a, key), keyedDigest(a, key));
    assert.notEqual(keyedDigest(a, key), keyedDigest(a, generateKey()));
  });

  test('UUID v7 válidos y ordenados por tiempo', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.ok(a < b);
  });
});
