import { createApp } from './create-app';
import { loadConfig } from './config';

async function main() {
  const config = loadConfig();
  const app = await createApp({ config });
  await app.listen(config.port, config.host);
}

void main();
