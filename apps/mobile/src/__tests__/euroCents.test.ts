import { euroCents, euroText } from '@/shell/euroCents';
import { i18n } from '@/shell/i18n';

describe('Importes escritos a mano', () => {
  test.each([
    ['12', 1200],
    ['11,50', 1150],
    ['11.50', 1150],
    ['0,5', 50],
    ['19.500', 1950000],
    ['1.250,50', 125050],
    [' 7 ', 700],
  ])('«%s» son %d céntimos', (typed, cents) => {
    expect(euroCents(typed)).toBe(cents);
  });

  test.each(['', 'abc', '1,234', '1.2.3', '-5', '1,5,0', '12.5000'])(
    '«%s» no es un importe',
    (typed) => {
      expect(euroCents(typed)).toBeNull();
    },
  );

  test('los céntimos vuelven al campo con coma', () => {
    expect(euroText(1200)).toBe('12');
    expect(euroText(1250)).toBe('12,50');
  });

  test('en inglés, con punto', async () => {
    await i18n.changeLanguage('en');
    expect(euroText(1250)).toBe('12.50');
    expect(euroCents('12.50')).toBe(1250);
    await i18n.changeLanguage('es');
  });
});
