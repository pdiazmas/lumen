// Metro: excluye del binario el código de los pilares apagados en LUMEN_PILLARS (TRV-18, NFR-17).
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const ALL = ['social', 'banco', 'trabajo', 'citas', 'comida', 'tienda'];
const raw = (process.env.LUMEN_PILLARS ?? '').trim();
const listed =
  raw === '' || raw === 'all'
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
  return resolved;
};

module.exports = config;
