import { TokenVerifier } from 'livekit-server-sdk';
import { LiveKitMedia } from './livekit';

describe('pases de LiveKit (MSG-17)', () => {
  test('el pase solo vale para una sala, con la cuenta como identidad', async () => {
    const config = { url: 'wss://llamadas.test', apiKey: 'clave', apiSecret: 'x'.repeat(32) };
    const token = await new LiveKitMedia(config).joinToken('sala-1', 'cuenta-1');
    const claims = await new TokenVerifier(config.apiKey, config.apiSecret).verify(token);
    expect(claims.sub).toBe('cuenta-1');
    expect(claims.video).toMatchObject({ room: 'sala-1', roomJoin: true });
    expect(claims.exp! - claims.nbf!).toBeLessThanOrEqual(600);
  });
});
