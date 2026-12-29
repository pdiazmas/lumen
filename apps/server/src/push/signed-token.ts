import { sign, type KeyObject } from 'node:crypto';

const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** JWT con ES256: así se identifica el servidor ante quien reparte los avisos. */
export function signedToken(header: object, claims: object, key: KeyObject): string {
  const content = `${encoded({ alg: 'ES256', ...header })}.${encoded(claims)}`;
  const signature = sign('sha256', Buffer.from(content), { key, dsaEncoding: 'ieee-p1363' });
  return `${content}.${signature.toString('base64url')}`;
}
