import type { Identity } from '@lumen/identity';
import type { AuthVerifier, Principal } from '../security/auth';

export class SessionVerifier implements AuthVerifier {
  constructor(private readonly identity: Identity) {}

  verify(token: string): Promise<Principal | null> {
    return this.identity.sessions.authenticate(token);
  }
}
