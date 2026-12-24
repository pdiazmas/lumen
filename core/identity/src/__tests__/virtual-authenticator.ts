import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();
const b64 = (data: Uint8Array) => Buffer.from(data).toString('base64url');
const UP = 0x01;
const UV = 0x04;
const AT = 0x40;

interface Signing {
  origin?: string;
  rpId?: string;
  /** Sin verificar a la persona (ni huella ni PIN): el servidor lo tiene que rechazar. */
  userVerified?: boolean;
  counter?: number;
}

/** Llave de mentira que firma de verdad (ES256, sin atestación), para probar passkeys sin móvil. */
export class VirtualAuthenticator {
  readonly id = randomBytes(32);
  private readonly keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  private counter = 0;

  get credentialId() {
    return b64(this.id);
  }

  create(options: Record<string, unknown>, signing: Signing = {}) {
    const { x, y } = this.keys.publicKey.export({ format: 'jwk' });
    const cose = Buffer.concat([
      Buffer.from('a5010203262001215820', 'hex'),
      Buffer.from(x!, 'base64url'),
      Buffer.from('225820', 'hex'),
      Buffer.from(y!, 'base64url'),
    ]);
    const length = Buffer.alloc(2);
    length.writeUInt16BE(this.id.length);
    const authData = Buffer.concat([
      this.header(AT, signing),
      Buffer.alloc(16),
      length,
      this.id,
      cose,
    ]);
    const attestation = Buffer.concat([
      Buffer.from('a363666d74646e6f6e656761747453746d74a0686175746844617461', 'hex'),
      Buffer.from([0x58, authData.length]),
      authData,
    ]);
    return this.wrap({
      clientDataJSON: b64(this.clientData('webauthn.create', options, signing)),
      attestationObject: b64(attestation),
      transports: ['internal'],
    });
  }

  get(options: Record<string, unknown>, signing: Signing = {}) {
    const authData = this.header(0, signing);
    const clientData = this.clientData('webauthn.get', options, signing);
    const signature = sign(
      'sha256',
      Buffer.concat([authData, sha256(clientData)]),
      this.keys.privateKey,
    );
    return this.wrap({
      clientDataJSON: b64(clientData),
      authenticatorData: b64(authData),
      signature: b64(signature),
    });
  }

  private wrap(response: Record<string, unknown>) {
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: 'public-key',
      clientExtensionResults: {},
      response,
    };
  }

  private header(extraFlags: number, { rpId, userVerified = true, counter }: Signing) {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(counter ?? ++this.counter);
    return Buffer.concat([
      sha256(rpId ?? 'localhost'),
      Buffer.from([UP | (userVerified ? UV : 0) | extraFlags]),
      count,
    ]);
  }

  private clientData(type: string, options: Record<string, unknown>, { origin }: Signing) {
    return Buffer.from(
      JSON.stringify({
        type,
        challenge: options.challenge,
        origin: origin ?? 'http://localhost:8081',
        crossOrigin: false,
      }),
    );
  }
}
