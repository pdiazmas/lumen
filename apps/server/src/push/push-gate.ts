import type { AppConfig } from '../config';
import { ApnsSender, type Push, type PushAddress, type PushResult, type PushSender } from './apns';
import type { PushNotices } from './push-notices';
import { WebPushSender } from './web-push';

/** Por dónde salen los avisos con la app cerrada, según lo que esté configurado. */
export class PushGate implements PushSender {
  readonly apns: ApnsSender | undefined;
  readonly web: WebPushSender | undefined;
  /** Se pone al arrancar: necesita los pilares ya en marcha. */
  notices: PushNotices | undefined;

  constructor(config: Pick<AppConfig, 'apns' | 'identity' | 'publicUrl' | 'webDir'>) {
    this.apns = config.apns && new ApnsSender(config.apns);
    this.web =
      config.identity && config.publicUrl && config.webDir
        ? new WebPushSender(config.identity.masterKey, config.publicUrl)
        : undefined;
  }

  get open(): boolean {
    return !!(this.apns ?? this.web);
  }

  async send(to: PushAddress, push: Push): Promise<PushResult> {
    const sender = to.webKeys ? this.web : this.apns;
    // Se quitó de la configuración: esa dirección no sirve hasta que la app la vuelva a dar.
    return sender ? sender.send(to, push) : 'gone';
  }
}
