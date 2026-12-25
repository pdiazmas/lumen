import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => JSON.parse(readFileSync(`apps/mobile/${path}`, 'utf8'));
/** Solo se usan al compilar o en la versión web. */
const NOT_IN_APP = new Set([
  '@config-plugins/react-native-webrtc',
  '@livekit/react-native-expo-plugin',
  'react-dom',
  'react-native-web',
]);

test('las licencias de la app incluyen cada dependencia, con su versión', () => {
  const { packages } = read('src/features/legal/licenses.generated.json');
  const listed = new Set(packages.map(({ name, version }) => `${name}@${version}`));
  const missing = Object.entries(read('package.json').dependencies)
    .filter(([name]) => !name.startsWith('@lumen/') && !NOT_IN_APP.has(name))
    .map(([name, version]) => `${name}@${version}`)
    .filter((dependency) => !listed.has(dependency));
  assert.deepEqual(missing, [], 'Ejecuta `pnpm --filter @lumen/mobile licenses`');
});
