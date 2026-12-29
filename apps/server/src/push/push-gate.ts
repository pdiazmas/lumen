import type { Identity } from '@lumen/identity';
import type { AppConfig } from '../config';
import { ApnsSender, type Push, type PushAddress, type PushResult, type PushSender } from './apns';
import type { PushNotices } from './push-notices';
import { WebPushSender } from './web-push';

/** Por dónde salen los avisos con la app cerrada, según lo que esté configurado. */
export class PushGate implements PushSender {
  readonly apns: ApnsSender | undefined;
  readonly web: WebPushSender | undefined;
  /** Donde espera lo de quien recoge sus avisos. Los dos se ponen al arrancar. */
  mailbox: Pick<Identity['pushTokens'], 'leave'> | undefined;
  notices: PushNotices | undefined;

  constructor(config: Pick<AppConfig, 'apns' | 'identity' | 'publicUrl' | 'webDir'>) {
    this.apns = config.apns && new ApnsSender(config.apns);
    this.web =
      config.identity && config.publicUrl && config.webDir
        ? new WebPushSender(config.identity.masterKey, config.publicUrl)
        : undefined;
  }

  async send(to: PushAddress, push: Push): Promise<PushResult> {
    if (to.kind === 'mailbox') {
      const { title, body, href } = push;
      await this.mailbox?.leave(to.sessionId, { title, body, href });
      return 'sent';
    }
    const sender = to.kind === 'web' ? this.web : this.apns;
    // Se quitó de la configuración: esa dirección no sirve hasta que la app la vuelva a dar.
    return sender ? sender.send(to, push) : 'gone';
  }
}
