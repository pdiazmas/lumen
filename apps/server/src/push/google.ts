import { createPrivateKey } from 'node:crypto';
import type { GoogleConfig } from '../config';
import type { Push, PushAddress, PushResult, PushSender } from './apns';
import { signedToken } from './signed-token';

const TIMEOUT_MS = 10_000;
/** Lo que dura el pase que da Google, y el margen con el que se pide otro. */
const PASS_SECONDS = 3600;
const PASS_MARGIN_MS = 5 * 60_000;
/** Pasado un día, un aviso ya no dice nada nuevo. */
const EXPIRES_SECONDS = 24 * 3600;
const PASS_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
/** El canal de Android donde salen; la app lo crea al dar su dirección (`reminderChannel.ts`). */
const CHANNEL = 'avisos';

/**
 * Avisos a Android con Firebase Cloud Messaging, el único reparto que Android deja despertar con la
 * app cerrada. El texto es siempre genérico: se ve con el móvil bloqueado y pasa por Google (SEC-05).
 */
export class GoogleSender implements PushSender {
  private readonly key;
  private pass: { value: string; until: number } | undefined;

  constructor(
    private readonly config: GoogleConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.key = createPrivateKey(config.key);
  }

  async send(
    { token }: Pick<PushAddress, 'token'>,
    { title, body, href, group }: Push,
  ): Promise<PushResult> {
    const message = {
      token,
      notification: { title, body },
      // Donde `expo-notifications` busca los datos de un aviso de fuera.
      data: { body: JSON.stringify({ href }) },
      android: {
        // Los que lo comparten se sustituyen: en la pantalla solo queda el último.
        collapse_key: group,
        priority: 'HIGH',
        ttl: `${EXPIRES_SECONDS}s`,
        notification: { channel_id: CHANNEL, tag: group },
      },
    };
    const response = await this.post(
      `https://fcm.googleapis.com/v1/projects/${this.config.projectId}/messages:send`,
      { authorization: `Bearer ${await this.currentPass()}`, 'content-type': 'application/json' },
      JSON.stringify({ message }),
    );
    if (response.ok) return 'sent';
    // La app se quitó de ese móvil o su dirección cambió.
    if (response.status === 404) return 'gone';
    if (response.status === 401) this.pass = undefined;
    throw new Error(`Aviso a Android rechazado: ${response.status}`);
  }

  /** Google no acepta la llave tal cual: se cambia por un pase de una hora. */
  private async currentPass(): Promise<string> {
    const now = Date.now();
    if (this.pass && now < this.pass.until) return this.pass.value;
    const iat = Math.floor(now / 1000);
    const claims = { iss: this.config.clientEmail, scope: SCOPE, aud: PASS_URL, iat };
    const assertion = signedToken(
      { typ: 'JWT' },
      { ...claims, exp: iat + PASS_SECONDS },
      this.key,
      'RS256',
    );
    const grant = { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion };
    const response = await this.post(
      PASS_URL,
      { 'content-type': 'application/x-www-form-urlencoded' },
      new URLSearchParams(grant).toString(),
    );
    if (!response.ok) throw new Error(`Google no da el pase para avisar: ${response.status}`);
    const { access_token: value, expires_in: seconds } = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.pass = { value, until: now + seconds * 1000 - PASS_MARGIN_MS };
    return value;
  }

  private post(url: string, headers: Record<string, string>, body: string) {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    return this.fetcher(url, { method: 'POST', headers, body, redirect: 'error', signal });
  }
}
