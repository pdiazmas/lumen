import type { WebPushSubscription } from '@lumen/contracts';
import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  type KeyObject,
} from 'node:crypto';
import type { Push, PushAddress, PushResult, PushSender } from './apns';
import { signedToken } from './signed-token';

const TIMEOUT_MS = 10_000;
/** Pasado un día, un aviso ya no dice nada nuevo. */
const TTL_SECONDS = 24 * 3600;
/** Apple pide no renovar la llave más de una vez por hora y que no dure más de un día. */
const KEY_LASTS_MS = 12 * 3600_000;
const RECORD_BYTES = 4096;
const CURVE = 'prime256v1';

const derived = (secret: Uint8Array, salt: Uint8Array, info: string | Uint8Array, bytes: number) =>
  Buffer.from(hkdfSync('sha256', secret, salt, info, bytes));

/** Cifra un aviso para un navegador (RFC 8291): quien lo reparte no puede leerlo. */
export function encryptPush(text: string, keys: WebPushSubscription['keys']): Buffer {
  const theirs = Buffer.from(keys.p256dh, 'base64url');
  const pair = createECDH(CURVE);
  const ours = pair.generateKeys();
  const secret = derived(
    pair.computeSecret(theirs),
    Buffer.from(keys.auth, 'base64url'),
    Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]),
    32,
  );
  const salt = randomBytes(16);
  const key = derived(secret, salt, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = derived(secret, salt, 'Content-Encoding: nonce\0', 12);
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD_BYTES);
  return Buffer.concat([
    salt,
    size,
    Buffer.from([ours.length]),
    ours,
    // El 2 marca el último trozo, y no hay más que uno.
    cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

/**
 * Avisos por la web (Push API), también en un iPhone sin la cuenta de desarrollador de Apple: basta
 * con la web de avisos en la pantalla de inicio (D-287). La llave sale de la clave maestra, así que
 * no hay nada que configurar ni que guardar.
 */
export class WebPushSender implements PushSender {
  /** La mitad pública de la llave: el navegador solo acepta avisos firmados con ella. */
  readonly publicKey: string;
  private readonly key: KeyObject;
  private readonly passes = new Map<string, { value: string; at: number }>();

  constructor(
    master: Uint8Array,
    /** A quién dirigirse si algo va mal: lo exige el protocolo. */
    private readonly contact: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    const pair = createECDH(CURVE);
    const secret = derived(master, Buffer.alloc(0), 'lumen web push', 32);
    pair.setPrivateKey(secret);
    const open = pair.getPublicKey();
    this.publicKey = open.toString('base64url');
    this.key = createPrivateKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        d: secret.toString('base64url'),
        x: open.subarray(1, 33).toString('base64url'),
        y: open.subarray(33).toString('base64url'),
      },
    });
  }

  async send({ token: endpoint, webKeys }: PushAddress, push: Push): Promise<PushResult> {
    if (!webKeys) throw new Error('Ese móvil no recibe avisos por la web');
    const response = await this.fetcher(endpoint, {
      method: 'POST',
      headers: {
        authorization: `vapid t=${this.pass(new URL(endpoint).origin)}, k=${this.publicKey}`,
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(TTL_SECONDS),
        topic: push.group,
        urgency: 'high',
      },
      body: new Uint8Array(encryptPush(JSON.stringify(push), webKeys)),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return 'sent';
    if (response.status === 404 || response.status === 410) return 'gone';
    throw new Error(`Aviso por la web rechazado: ${response.status}`);
  }

  private pass(origin: string): string {
    const now = Date.now();
    const known = this.passes.get(origin);
    if (known && now - known.at < KEY_LASTS_MS) return known.value;
    // Vale una hora más de lo que se usa.
    const exp = Math.floor((now + KEY_LASTS_MS) / 1000) + 3600;
    const value = signedToken({ typ: 'JWT' }, { aud: origin, exp, sub: this.contact }, this.key);
    this.passes.set(origin, { value, at: now });
    return value;
  }
}
