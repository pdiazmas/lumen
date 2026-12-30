import { sign, type KeyObject } from 'node:crypto';

const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** JWT firmado: así se identifica el servidor ante quien reparte los avisos. Google pide RS256. */
export function signedToken(
  header: object,
  claims: object,
  key: KeyObject,
  alg: 'ES256' | 'RS256' = 'ES256',
): string {
  const content = `${encoded({ alg, ...header })}.${encoded(claims)}`;
  const signature = sign('sha256', Buffer.from(content), { key, dsaEncoding: 'ieee-p1363' });
  return `${content}.${signature.toString('base64url')}`;
}
