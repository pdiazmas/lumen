import { createPrivateKey } from 'node:crypto';
import { connect } from 'node:http2';
import type { PushTarget } from '@lumen/identity';
import type { ApnsConfig } from '../config';
import { signedToken } from './signed-token';

const TIMEOUT_MS = 10_000;
/** Apple rechaza una llave de más de una hora y que se hagan demasiadas. */
const KEY_LASTS_MS = 50 * 60_000;
/** Pasado un día, un aviso ya no dice nada nuevo. */
const EXPIRES_SECONDS = 24 * 3600;

export interface Push {
  title: string;
  body: string;
  /** Pantalla que abre al tocarlo. */
  href: string;
  /** Los que lo comparten se sustituyen: en la pantalla solo queda el último. */
  group: string;
  /** Quién escribe y qué, cerrado para ese móvil: si lo sabe abrir, lo enseña en su lugar (D-298). */
  sealed?: string;
  /** Se enseña sin sonar. */
  silent?: boolean;
}
/** `gone`: ese móvil ya no los recibe. */
export type PushResult = 'sent' | 'gone';
export type PushAddress = Pick<PushTarget, 'kind' | 'sessionId' | 'token' | 'webKeys'>;
export interface PushSender {
  send(to: PushAddress, push: Push): Promise<PushResult>;
}

/** Lo más que admite Apple en un aviso. */
const MAX_BYTES = 4096;

/**
 * Avisos a iPhone directamente con Apple, sin otra empresa en medio. El texto que pasa por Apple es
 * siempre genérico (SEC-05); lo que lo sustituye va cifrado y solo lo abre el móvil (D-298).
 */
export class ApnsSender implements PushSender {
  private readonly key;
  private pass: { value: string; at: number } | undefined;

  constructor(
    private readonly config: ApnsConfig,
    private readonly origin = `https://api.${config.sandbox ? 'sandbox.' : ''}push.apple.com`,
  ) {
    this.key = createPrivateKey(config.key);
  }

  async send(
    { token }: Pick<PushAddress, 'token'>,
    { title, body, href, group, sealed, silent }: Push,
  ): Promise<PushResult> {
    const sound = silent ? {} : { sound: 'default' };
    const generic = {
      aps: { alert: { title, body }, ...sound, 'thread-id': group },
      // Donde `expo-notifications` busca los datos de un aviso de fuera.
      body: { href },
    };
    const named = JSON.stringify({
      ...generic,
      aps: { ...generic.aps, 'mutable-content': 1 },
      sealed,
    });
    // Un mensaje muy largo no cabe: ese avisa sin decir de quién.
    const fits = sealed !== undefined && Buffer.byteLength(named) <= MAX_BYTES;
    const { status, reason } = await this.post(
      token,
      fits ? named : JSON.stringify(generic),
      // Cada mensaje con nombre es un aviso; los genéricos se sustituyen.
      fits ? {} : { 'apns-collapse-id': group },
    );
    if (status === 200) return 'sent';
    if (status === 410 || reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic')
      return 'gone';
    throw new Error(`Apple ha rechazado el aviso: ${status} ${reason}`.trim());
  }

  private bearer(): string {
    const now = Date.now();
    if (!this.pass || now - this.pass.at > KEY_LASTS_MS) {
      const { keyId, teamId } = this.config;
      const claims = { iss: teamId, iat: Math.floor(now / 1000) };
      this.pass = { value: signedToken({ kid: keyId }, claims, this.key), at: now };
    }
    return this.pass.value;
  }

  /** Apple solo habla HTTP/2, que `fetch` no usa. */
  private post(
    token: string,
    payload: string,
    extra: Record<string, string>,
  ): Promise<{ status: number; reason: string }> {
    return new Promise((resolve, reject) => {
      const session = connect(this.origin);
      const fail = (error: Error) => {
        session.destroy();
        reject(error);
      };
      session.once('error', fail);
      const request = session.request({
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        authorization: `bearer ${this.bearer()}`,
        'apns-topic': this.config.topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + EXPIRES_SECONDS),
        ...extra,
      });
      let status = 0;
      let answer = '';
      request.setEncoding('utf8');
      request.setTimeout(TIMEOUT_MS, () => fail(new Error('Apple no contesta')));
      request.once('error', fail);
      request.once('response', (headers) => (status = Number(headers[':status'])));
      request.on('data', (chunk: string) => (answer += chunk));
      request.once('end', () => {
        session.close();
        let reason = '';
        try {
          reason = String((JSON.parse(answer) as { reason?: string }).reason ?? '');
        } catch {
          // Sin cuerpo: ha ido bien.
        }
        resolve({ status, reason });
      });
      request.end(payload);
    });
  }
}
