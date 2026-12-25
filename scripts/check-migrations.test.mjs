import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

const script = resolve('scripts/check-migrations.mjs');
const folder = 'core/modulo/drizzle';
let repo;

const write = (path, text) => writeFileSync(join(repo, folder, path), text);
const journal = (...entries) =>
  write(
    'meta/_journal.json',
    JSON.stringify({ entries: entries.map(([tag, when], idx) => ({ idx, when, tag })) }),
  );
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...args], {
    cwd: repo,
    stdio: 'pipe',
  });
const check = (base = 'HEAD') =>
  spawnSync(process.execPath, [script], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, MIGRATIONS_BASE: base },
  });

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'migraciones-'));
  mkdirSync(join(repo, folder, 'meta'), { recursive: true });
  write('0000_a.sql', 'select 1;');
  journal(['0000_a', 10]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'publicada');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

test('una migración nueva detrás de las publicadas vale', () => {
  write('0001_b.sql', 'select 2;');
  journal(['0000_a', 10], ['0001_b', 20]);
  assert.equal(check().status, 0);
});

test('una publicada no puede cambiar de SQL, de fecha ni de nombre', () => {
  write('0000_a.sql', 'select 2;');
  assert.match(check().stderr, /su SQL ha cambiado/);
  write('0000_a.sql', 'select 1;');
  journal(['0000_a', 11]);
  assert.match(check().stderr, /ha cambiado de sitio, fecha o nombre/);
  write('0000_b.sql', 'select 1;');
  journal(['0000_b', 10]);
  assert.match(check().stderr, /ha cambiado de sitio, fecha o nombre/);
});

test('un módulo publicado no puede desaparecer', () => {
  mkdirSync(join(repo, 'core/otro/drizzle/meta'), { recursive: true });
  writeFileSync(join(repo, 'core/otro/drizzle/meta/_journal.json'), '{"entries":[]}');
  rmSync(join(repo, folder), { recursive: true });
  assert.match(check().stderr, /han desaparecido/);
});

test('una con fecha anterior a la última no se aplicaría', () => {
  write('0001_b.sql', 'select 2;');
  journal(['0000_a', 10], ['0001_b', 5]);
  assert.match(check().stderr, /fecha anterior/);
});

test('si se pide comparar y no se puede, falla', () => {
  assert.notEqual(check('no-existe').status, 0);
});
