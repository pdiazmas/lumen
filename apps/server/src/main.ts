import { createApp } from './create-app';
import { loadConfig } from './config';
import { bootstrapIdentity } from './identity/bootstrap';
import { SessionVerifier } from './identity/verifier';
import { bootstrapMessaging } from './messaging/bootstrap';

async function main() {
  const config = loadConfig();
  const { identity, devOutbox } = await bootstrapIdentity(config);
  const { messaging, hub } = await bootstrapMessaging(config, identity);
  const app = await createApp({ config, identity, messaging, devOutbox });
  await app.listen(config.port, config.host);
  if (identity && messaging && hub) {
    hub.attach(app.getHttpServer(), new SessionVerifier(identity), messaging, config.corsOrigins);
  }
}

void main();
