import { createPrivateKey, sign } from 'node:crypto';
import { connect } from 'node:http2';
import type { ApnsConfig } from '../config';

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
}
/** `gone`: ese móvil ya no tiene la app. */
export type PushResult = 'sent' | 'gone';
export interface PushSender {
  send(token: string, push: Push): Promise<PushResult>;
}

const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * Avisos a iPhone directamente con Apple, sin otra empresa en medio. El texto es siempre genérico:
 * se ve con el móvil bloqueado y pasa por Apple (SEC-05).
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

  async send(token: string, { title, body, href, group }: Push): Promise<PushResult> {
    const { status, reason } = await this.post(token, group, {
      aps: { alert: { title, body }, sound: 'default', 'thread-id': group },
      // Donde `expo-notifications` busca los datos de un aviso de fuera.
      body: { href },
    });
    if (status === 200) return 'sent';
    if (status === 410 || reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic')
      return 'gone';
    throw new Error(`Apple ha rechazado el aviso: ${status} ${reason}`.trim());
  }

  private bearer(): string {
    const now = Date.now();
    if (!this.pass || now - this.pass.at > KEY_LASTS_MS) {
      const { keyId, teamId } = this.config;
      const content = `${encoded({ alg: 'ES256', kid: keyId })}.${encoded({ iss: teamId, iat: Math.floor(now / 1000) })}`;
      const signature = sign('sha256', Buffer.from(content), {
        key: this.key,
        dsaEncoding: 'ieee-p1363',
      });
      this.pass = { value: `${content}.${signature.toString('base64url')}`, at: now };
    }
    return this.pass.value;
  }

  /** Apple solo habla HTTP/2, que `fetch` no usa. */
  private post(
    token: string,
    group: string,
    payload: object,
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
        'apns-collapse-id': group,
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
      request.end(JSON.stringify(payload));
    });
  }
}
