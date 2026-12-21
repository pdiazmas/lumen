#!/usr/bin/env node
// Comprueba en cada entrega que las pantallas solo usan el sistema de diseño (NFR-21) y que todo lo
// pulsable se anuncia a los lectores de pantalla (NFR-13):
//   1. Ningún color escrito a mano (hex, rgb, hsl): los colores salen de los tokens de @lumen/ui.
//   2. Ninguna fuente escrita a mano: se usa fontFamily() o las variantes de Text.
//   3. Cada Pressable o Touchable lleva accessibilityRole y accessibilityLabel.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = new URL('..', import.meta.url).pathname;
const SOURCES = ['apps/mobile/src', 'apps/admin/app', 'apps/admin/lib', 'apps/admin/src'];
const SKIP_DIRS = new Set(['node_modules', '__tests__', '.next']);
/** Efectos de imagen, no colores de interfaz: tiñen la foto o el vídeo y no dependen del tema. */
const COLOR_EXEMPT = new Set(['apps/mobile/src/pillars/social/filters.ts']);
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i;
const PRESSABLE = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight']);
const A11Y_PROPS = ['accessibilityRole', 'accessibilityLabel'];

function* files(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(tsx?|css)$/.test(name) && !/\.(test|generated)\./.test(name)) yield path;
  }
}

function checkSource(file, text, report) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const at = (node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) && COLOR.test(node.text) && !COLOR_EXEMPT.has(file)) {
      report(file, at(node), `color escrito a mano «${node.text}»: usa un token de @lumen/ui`);
    }
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(source) === 'fontFamily' &&
      ts.isStringLiteralLike(node.initializer)
    ) {
      report(file, at(node), 'fuente escrita a mano: usa fontFamily() o una variante de Text');
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      if (PRESSABLE.has(tag)) {
        const props = new Set(
          node.attributes.properties
            .filter(ts.isJsxAttribute)
            .map((attribute) => attribute.name.getText(source)),
        );
        const spread = node.attributes.properties.some(ts.isJsxSpreadAttribute);
        const missing = A11Y_PROPS.filter((prop) => !props.has(prop));
        if (missing.length && !spread) {
          report(file, at(node), `<${tag}> sin ${missing.join(' ni ')}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const problems = [];
const report = (file, line, message) => problems.push(`${file}:${line}  ${message}`);
for (const dir of SOURCES) {
  for (const path of files(join(ROOT, dir))) {
    const file = relative(ROOT, path);
    const text = readFileSync(path, 'utf8');
    if (path.endsWith('.css')) {
      text
        .split('\n')
        .forEach((line, i) => COLOR.test(line) && report(file, i + 1, 'color en CSS'));
    } else checkSource(file, text, report);
  }
}

if (problems.length) {
  console.error(`Sistema de diseño y accesibilidad: ${problems.length} problemas\n`);
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Sistema de diseño y accesibilidad: ok');
