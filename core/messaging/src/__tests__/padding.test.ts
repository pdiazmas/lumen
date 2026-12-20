import { pad, unpad } from '../client/padding';

describe('Relleno de mensajes', () => {
  test.each([0, 1, 158, 159, 160, 500])(
    '%i bytes se rellenan a múltiplos de 160 y se recuperan',
    (n) => {
      const message = new Uint8Array(n).fill(7);
      const padded = pad(message);
      expect(padded.length % 160).toBe(0);
      expect(padded.length).toBeGreaterThan(n);
      expect(unpad(padded)).toEqual(message);
    },
  );

  test('un relleno sin marca se rechaza', () => {
    expect(() => unpad(new Uint8Array(160))).toThrow();
  });
});
