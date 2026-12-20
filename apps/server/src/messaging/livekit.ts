import { LumenError } from '@lumen/contracts';
import type { CallMedia } from '@lumen/messaging';
import { AccessToken } from 'livekit-server-sdk';
import type { LiveKitConfig } from '../config';

/** El pase sirve solo para entrar: caduca a los 10 minutos. */
const TOKEN_TTL = '10m';

/** Pases de LiveKit firmados con las credenciales del servidor de llamadas. */
export class LiveKitMedia implements CallMedia {
  readonly url: string;

  constructor(private readonly config: LiveKitConfig) {
    this.url = config.url;
  }

  async joinToken(room: string, accountId: string): Promise<string> {
    const token = new AccessToken(this.config.apiKey, this.config.apiSecret, {
      identity: accountId,
      ttl: TOKEN_TTL,
    });
    token.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true });
    return token.toJwt();
  }
}

/** Sin servidor de llamadas (solo en desarrollo): no se puede entrar en ninguna sala. */
export const noCallMedia: CallMedia = {
  url: '',
  joinToken: async () => {
    throw new LumenError('NOT_FOUND');
  },
};
