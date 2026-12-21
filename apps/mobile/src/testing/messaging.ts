import type {
  AccountBundles,
  IncomingEnvelope,
  PublicProfile,
  RegisterDeviceRequest,
} from '@lumen/contracts';
import { decryptStream, encryptStream, generateKey, uuidv7 } from '@lumen/crypto';
import { NodeSignalEngine } from '@lumen/crypto/signal';
import { fromBase64, toBase64, type MessagingApi } from '@lumen/messaging/client';
import type { AttachmentFiles } from '@/messaging/attachments';
import { MessagingRuntime, type RuntimeDeps } from '@/messaging/runtime';
import { MemoryMessagingStore } from '@/messaging/store';

interface FakeDevice extends RegisterDeviceRequest {
  deviceId: number;
}

/**
 * Servidor de mensajería en memoria para las pruebas de la app: guarda claves públicas y sobres
 * opacos, igual que el real (core/messaging). Un dispositivo por cuenta.
 */
export class FakeMessagingServer {
  private readonly devices = new Map<string, FakeDevice>();
  private readonly queues = new Map<string, IncomingEnvelope[]>();
  /** Adjuntos tal como los guarda el servidor: solo bytes cifrados. */
  readonly blobs = new Map<string, Uint8Array>();
  /** Archivos del «móvil»: ruta local → contenido en claro. */
  readonly localFiles = new Map<string, Uint8Array>();

  files(): AttachmentFiles {
    return {
      upload: async (uri) => {
        const plain = this.localFiles.get(uri);
        if (!plain) throw new Error('archivo desconocido');
        const key = generateKey();
        const id = uuidv7();
        this.blobs.set(id, await encryptStream(key, plain));
        return { id, key: toBase64(key), size: plain.length };
      },
      download: async (pointer) => {
        const sealed = this.blobs.get(pointer.id);
        if (!sealed) throw new Error('adjunto caducado');
        const uri = `file:///cache/adjuntos/${pointer.id}`;
        this.localFiles.set(uri, await decryptStream(fromBase64(pointer.key), sealed));
        return uri;
      },
      remove: async (pointer) => {
        this.localFiles.delete(`file:///cache/adjuntos/${pointer.id}`);
      },
    };
  }

  api(accountId: string): MessagingApi {
    const queue = () => this.queues.get(accountId) ?? [];
    return {
      register: async (req) => {
        this.devices.set(accountId, { ...req, deviceId: 1 });
        return { deviceId: 1 };
      },
      uploadPreKeys: async ({ preKeys, kyberPreKeys }) => {
        const d = this.devices.get(accountId)!;
        d.preKeys.push(...preKeys);
        d.kyberPreKeys.push(...kyberPreKeys);
      },
      preKeyCount: async () => {
        const d = this.devices.get(accountId)!;
        return { preKeys: d.preKeys.length, kyberPreKeys: d.kyberPreKeys.length };
      },
      bundles: async (target): Promise<AccountBundles> => {
        const d = target === accountId ? undefined : this.devices.get(target);
        if (!d) return { accountId: target, devices: [] };
        const preKey = d.preKeys.shift();
        return {
          accountId: target,
          devices: [
            {
              deviceId: d.deviceId,
              registrationId: d.registrationId,
              identityKey: d.identityKey,
              signedPreKey: d.signedPreKey,
              kyberPreKey: d.kyberPreKeys.shift() ?? d.lastResortKyberPreKey,
              ...(preKey ? { preKey } : {}),
            },
          ],
        };
      },
      send: async ({ recipientId, envelopes }) => {
        const serverTimestamp = new Date().toISOString();
        const incoming = envelopes.map(({ type, body }) => ({
          id: uuidv7(),
          senderId: accountId,
          senderDeviceId: 1,
          type,
          body,
          serverTimestamp,
        }));
        this.queues.set(recipientId, [...(this.queues.get(recipientId) ?? []), ...incoming]);
        return { serverTimestamp };
      },
      inbox: async () => ({ envelopes: queue().slice(0, 100), more: queue().length > 100 }),
      ack: async (ids) => {
        this.queues.set(
          accountId,
          queue().filter((e) => !ids.includes(e.id)),
        );
      },
    };
  }

  /** Mensajería real (libsignal de Node) de una cuenta contra este servidor. */
  async runtime(
    accountId: string,
    profiles: PublicProfile[],
    options: Pick<RuntimeDeps, 'now' | 'policies'> = {},
  ): Promise<MessagingRuntime> {
    const runtime = new MessagingRuntime({
      accountId,
      engine: await NodeSignalEngine.create(),
      api: this.api(accountId),
      store: new MemoryMessagingStore(),
      files: this.files(),
      ...options,
      profiles: async (id) => {
        const found = profiles.find((p) => p.accountId === id);
        if (!found) throw new Error('perfil desconocido');
        return found;
      },
    });
    await runtime.start();
    return runtime;
  }
}
