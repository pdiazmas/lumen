/** Qué va en la barra y qué en la órbita (TRV-01). */
import { splitBar } from '@/shell/mainBar';

const of = (...keys: string[]) => splitBar(keys.map((key) => ({ key })));
const keys = (list: { key: string }[]) => list.map(({ key }) => key).join(' ');

test('el resto va a la órbita por orden, y un pilar que no está en la lista, al final', () => {
  const { bar, more } = of(
    'nuevo',
    'trabajo',
    'citas',
    'banco',
    'tienda',
    'comida',
    'social',
    'inicio',
  );
  expect(keys(bar)).toBe('inicio social comida tienda');
  expect(keys(more)).toBe('banco citas trabajo nuevo');
});

test('si falta uno de la barra, su hueco lo ocupa Banco', () => {
  expect(keys(of('trabajo', 'banco', 'comida', 'social', 'inicio').bar)).toBe(
    'inicio social comida banco',
  );
});
