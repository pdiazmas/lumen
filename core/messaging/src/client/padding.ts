/**
 * Relleno del texto antes de cifrarlo, como en Signal: oculta la longitud exacta del mensaje.
 * Se añade 0x80 y ceros hasta un múltiplo de 160 bytes.
 */
const BLOCK = 160;

export function pad(message: Uint8Array): Uint8Array {
  const size = Math.ceil((message.length + 1) / BLOCK) * BLOCK;
  const out = new Uint8Array(size);
  out.set(message);
  out[message.length] = 0x80;
  return out;
}

export function unpad(padded: Uint8Array): Uint8Array {
  for (let i = padded.length - 1; i >= 0; i--) {
    if (padded[i] === 0x80) return padded.subarray(0, i);
    if (padded[i] !== 0) break;
  }
  throw new Error('Relleno no válido');
}
