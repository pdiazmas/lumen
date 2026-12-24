#!/usr/bin/env node
/**
 * Compila el núcleo en Rust para el módulo nativo `lumen-crypto` de la app y genera sus enlaces
 * UniFFI. Lo llaman el podspec (iOS) y Gradle (Android) al compilar la app; solo vuelve a compilar
 * si el código del núcleo ha cambiado.
 *
 *   node build-native.mjs ios <carpeta>      → LumenCryptoFFI.xcframework y generated/*.swift
 *   node build-native.mjs android <carpeta>  → jniLibs/<abi>/liblumen_crypto.so y generated/*.kt
 *
 * Necesita rustup con los targets del sistema (los instala si faltan); en Android, además,
 * cargo-ndk y el NDK de Android (ANDROID_NDK_HOME).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const crate = resolve(dirname(fileURLToPath(import.meta.url)), '../rust');
const [platform, outArg] = process.argv.slice(2);
if (!['ios', 'android'].includes(platform) || !outArg) {
  console.error('Uso: build-native.mjs <ios|android> <carpeta de salida>');
  process.exit(1);
}
const out = resolve(outArg);
const stampFile = join(out, '.lumen-crypto-stamp');
const stamp = crateHash();
if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) process.exit(0);

const IOS_TARGETS = {
  device: ['aarch64-apple-ios'],
  simulator: ['aarch64-apple-ios-sim', 'x86_64-apple-ios'],
};
const ANDROID_ABIS = { 'arm64-v8a': 'aarch64-linux-android', x86_64: 'x86_64-linux-android' };

const run = (cmd, args, env = {}) =>
  execFileSync(cmd, args, { cwd: crate, stdio: 'inherit', env: { ...process.env, ...env } });
// Lo de después de `--` es para el binario que se ejecuta: las opciones de cargo van antes.
const cargo = (args, env) => {
  const at = args.includes('--') ? args.indexOf('--') : args.length;
  return run('cargo', [...args.slice(0, at), '--locked', '--release', ...args.slice(at)], env);
};
const lib = (target, file) => join(crate, 'target', target ?? '', 'release', file);

function crateHash() {
  const hash = createHash('sha256');
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else hash.update(relative(crate, path)).update(readFileSync(path));
    }
  };
  walk(join(crate, 'src'));
  for (const file of ['Cargo.toml', 'Cargo.lock']) hash.update(readFileSync(join(crate, file)));
  // Un cambio en este script también obliga a recompilar.
  hash.update(readFileSync(fileURLToPath(import.meta.url)));
  return `${platform}:${hash.digest('hex')}`;
}

/** Enlaces Swift o Kotlin a partir de la biblioteca compilada para este ordenador. */
function bindings(language, dir) {
  cargo(['build', '--lib', '--features', 'ffi']);
  const host = ['liblumen_crypto.dylib', 'liblumen_crypto.so']
    .map((f) => lib(null, f))
    .find(existsSync);
  if (!host) throw new Error('No se encuentra la biblioteca compilada del núcleo');
  rmSync(dir, { recursive: true, force: true });
  cargo([
    'run',
    '--features',
    'bindgen',
    '--bin',
    'uniffi-bindgen',
    '--',
    'generate',
    '--library',
    host,
    '--language',
    language,
    '--out-dir',
    dir,
  ]);
}

function buildIos() {
  const targets = [...IOS_TARGETS.device, ...IOS_TARGETS.simulator];
  run('rustup', ['target', 'add', ...targets]);
  const env = { IPHONEOS_DEPLOYMENT_TARGET: '16.4' };
  for (const target of targets)
    cargo(['build', '--lib', '--features', 'ffi', '--target', target], env);

  const generated = join(out, 'generated');
  bindings('swift', generated);
  const headers = join(out, 'build', 'headers');
  rmSync(headers, { recursive: true, force: true });
  mkdirSync(headers, { recursive: true });
  cpSync(join(generated, 'lumen_cryptoFFI.h'), join(headers, 'lumen_cryptoFFI.h'));
  cpSync(join(generated, 'lumen_cryptoFFI.modulemap'), join(headers, 'module.modulemap'));
  for (const file of readdirSync(generated))
    if (!file.endsWith('.swift')) rmSync(join(generated, file));

  // El simulador junta sus dos arquitecturas en una sola biblioteca.
  // CocoaPods exige el mismo nombre de biblioteca en todas las variantes del xcframework.
  mkdirSync(join(out, 'build', 'simulator'), { recursive: true });
  const simulator = join(out, 'build', 'simulator', 'liblumen_crypto.a');
  run('lipo', [
    '-create',
    ...IOS_TARGETS.simulator.map((t) => lib(t, 'liblumen_crypto.a')),
    '-output',
    simulator,
  ]);
  const framework = join(out, 'LumenCryptoFFI.xcframework');
  rmSync(framework, { recursive: true, force: true });
  run('xcodebuild', [
    '-create-xcframework',
    '-library',
    lib(IOS_TARGETS.device[0], 'liblumen_crypto.a'),
    '-headers',
    headers,
    '-library',
    simulator,
    '-headers',
    headers,
    '-output',
    framework,
  ]);
  rmSync(join(out, 'build'), { recursive: true, force: true });
}

function buildAndroid() {
  run('rustup', ['target', 'add', ...Object.values(ANDROID_ABIS)]);
  const jniLibs = join(out, 'jniLibs');
  rmSync(jniLibs, { recursive: true, force: true });
  run('cargo', [
    'ndk',
    ...Object.keys(ANDROID_ABIS).flatMap((abi) => ['-t', abi]),
    '-o',
    jniLibs,
    'build',
    '--locked',
    '--release',
    '--lib',
    '--features',
    'ffi',
  ]);
  bindings('kotlin', join(out, 'generated'));
}

mkdirSync(out, { recursive: true });
if (platform === 'ios') buildIos();
else buildAndroid();
writeFileSync(stampFile, stamp);
