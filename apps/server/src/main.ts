import { createApp } from './create-app';
import { loadConfig } from './config';
import { bootstrapIdentity } from './identity/bootstrap';

async function main() {
  const config = loadConfig();
  const { identity, devOutbox } = await bootstrapIdentity(config);
  const app = await createApp({ config, identity, devOutbox });
  await app.listen(config.port, config.host);
}

void main();
