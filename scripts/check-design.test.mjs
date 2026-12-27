import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSource } from './check-design.mjs';

const problems = (code) => {
  const found = [];
  checkSource('apps/mobile/src/x.tsx', code, (_file, _line, message) => found.push(message));
  return found.length;
};
const imports = "import { Text as T, Pressable, View } from 'react-native';";

const BAD = {
  'color en hexadecimal': "const s = { color: '#ff0000' };",
  'color por nombre': "const s = { backgroundColor: 'red' };",
  'color por nombre en una condición': "const s = { borderColor: on ? 'white' : token };",
  'rgba con variables': 'const s = { shadow: `rgba(255,0,0,${n})` };',
  'fuente a mano con condición': "const s = { fontFamily: bold ? 'Inter-Bold' : 'Inter' };",
  'Pressable sin etiqueta': `${imports} const x = <Pressable onPress={f} />;`,
  'Touchable de cualquier tipo': 'const x = <TouchableWithoutFeedback onPress={f} />;',
  'texto de React Native pulsable': `${imports} const x = <T onPress={f}>Más</T>;`,
  'componente animado pulsable':
    'const Box = Animated.createAnimatedComponent(Pressable); const x = <Box onPress={f} />;',
};
const GOOD = {
  'color de un token y transparente': "const s = { color: c.ink, backgroundColor: 'transparent' };",
  'un texto que no es color': "const s = { mood: 'red', label: 'white' };",
  'componente propio pulsable':
    "import { Button } from '@lumen/ui'; const x = <Button onPress={f} />;",
  'Pressable con rol y etiqueta': `${imports} const x = <Pressable accessibilityRole="button" accessibilityLabel="Más" onPress={f} />;`,
  'vista que no se pulsa': `${imports} const x = <View />;`,
};

for (const [name, code] of Object.entries(BAD))
  test(`detecta: ${name}`, () => assert.equal(problems(code), 1));
for (const [name, code] of Object.entries(GOOD))
  test(`admite: ${name}`, () => assert.equal(problems(code), 0));
