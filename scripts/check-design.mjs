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
/** Nombres de color de CSS que alguien escribiría; `transparent` no pinta nada y se admite. */
const NAMED_COLOR =
  /^(black|white|red|green|blue|yellow|orange|purple|pink|brown|gray|grey|cyan|magenta|gold|silver|navy|teal|(dark|light)(gray|grey|red|green|blue))$/i;
const COLOR_PROP = /color$/i;
/** De aquí salen los componentes sin rol propio: si se pulsan, hay que decir qué son. */
const PRIMITIVES = new Set([
  'react-native',
  'react-native-gesture-handler',
  'react-native-reanimated',
]);
const PRESSABLE = /^(Pressable|Touchable\w+)$/;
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

/** Los componentes sin rol propio que importa o crea (`createAnimatedComponent`) un archivo. */
function primitivesOf(source) {
  const names = new Set();
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && PRIMITIVES.has(node.moduleSpecifier.text)) {
      const { name, namedBindings } = node.importClause ?? {};
      if (name) names.add(name.text);
      if (namedBindings && ts.isNamedImports(namedBindings))
        namedBindings.elements.forEach((e) => names.add(e.name.text));
    }
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      /createAnimatedComponent$/.test(node.initializer.expression.getText(source))
    )
      names.add(node.name.getText(source));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

const isText = (node) => ts.isStringLiteralLike(node) || ts.isTemplateHead(node);

/** Los textos que puede valer una expresión: uno solo, o los dos lados de una condición. */
const textsIn = (node) =>
  ts.isStringLiteralLike(node)
    ? [node]
    : ts.isConditionalExpression(node)
      ? [...textsIn(node.whenTrue), ...textsIn(node.whenFalse)]
      : [];

/** Revisa un archivo de la app o del panel y llama a `report` con cada problema. */
export function checkSource(file, text, report) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const primitives = primitivesOf(source);
  const at = (node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const visit = (node) => {
    if (isText(node) && COLOR.test(node.text) && !COLOR_EXEMPT.has(file)) {
      report(file, at(node), `color escrito a mano «${node.text}»: usa un token de @lumen/ui`);
    }
    if (ts.isPropertyAssignment(node)) {
      const property = node.name.getText(source);
      const texts = textsIn(node.initializer);
      if (property === 'fontFamily' && texts.length)
        report(file, at(node), 'fuente escrita a mano: usa fontFamily() o una variante de Text');
      const named = COLOR_PROP.test(property) && texts.find((t) => NAMED_COLOR.test(t.text));
      if (named)
        report(file, at(node), `color escrito a mano «${named.text}»: usa un token de @lumen/ui`);
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      const props = new Set(
        node.attributes.properties
          .filter(ts.isJsxAttribute)
          .map((attribute) => attribute.name.getText(source)),
      );
      const primitive = primitives.has(tag.split('.')[0]);
      if (PRESSABLE.test(tag) || (primitive && props.has('onPress'))) {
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

function main() {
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
}

if (import.meta.main) main();
