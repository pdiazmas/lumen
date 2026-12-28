// Metro: excluye del binario el código de los pilares apagados (TRV-18, NFR-17). Los dice LUMEN_PILLARS
// y, si está vacía, la edición de la rama.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const edition = require('../../packages/contracts/src/edition.json');

const ALL = ['social', 'banco', 'trabajo', 'citas', 'comida', 'tienda'];
const raw = (process.env.LUMEN_PILLARS || edition.pillars).trim();
const listed =
  raw === 'all'
    ? ALL
    : raw
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
const unknown = listed.filter((p) => ![...ALL, 'empresas'].includes(p));
if (unknown.length)
  throw new Error(`LUMEN_PILLARS contiene pilares desconocidos: ${unknown.join(', ')}`);
const enabled = ALL.filter((p) => listed.includes(p));

// La lista se inyecta en el código como constante para que la barra de pilares solo muestre los activos.
process.env.EXPO_PUBLIC_LUMEN_PILLARS = enabled.join(',');

const config = getDefaultConfig(__dirname);
// expo-sqlite en web carga su motor como .wasm.
config.resolver.assetExts.push('wasm');
const pillarsDir = path.join(__dirname, 'src', 'pillars');
const stub = path.join(pillarsDir, 'disabled.tsx');

/**
 * Lo que el móvil nunca usa y Metro metería igual, que no deja fuera lo que solo se importa si hace falta
 * (NFR-17). libsodium: allí todo el cifrado va por el núcleo nativo. Los idiomas de zod: sus mensajes
 * no se enseñan, y el inglés lo carga aparte.
 */
const UNUSED_ON_PHONE = /\/(libsodium-wrappers-sumo|zod\/v4\/locales\/index\.js$)/;

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolved = upstream
    ? upstream(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
  if (resolved.type === 'sourceFile' && resolved.filePath.startsWith(pillarsDir + path.sep)) {
    const pillar = path.relative(pillarsDir, resolved.filePath).split(path.sep)[0];
    if (ALL.includes(pillar) && !enabled.includes(pillar))
      return { type: 'sourceFile', filePath: stub };
  }
  if (
    platform !== 'web' &&
    resolved.type === 'sourceFile' &&
    UNUSED_ON_PHONE.test(resolved.filePath)
  )
    return { type: 'empty' };
  return resolved;
};

module.exports = config;
