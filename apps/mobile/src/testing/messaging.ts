import type {
  AccountBundles,
  IncomingEnvelope,
  PublicProfile,
  RegisterDeviceRequest,
} from '@lumen/contracts';
import { decryptStream, encryptStream, generateKey, uuidv7 } from '@lumen/crypto';
import { createNodeOlmEngine } from '@lumen/crypto/olm';
import { fromBase64, toBase64, type MessagingApi } from '@lumen/messaging/client';
import { ApiError } from '@/api/client';
import type { AttachmentFiles } from '@/messaging/attachmentFormat';
import { MessagingRuntime, type RuntimeDeps } from '@/messaging/runtime';
import { MemoryMessagingStore } from '@/messaging/memoryStore';

/** Tres personas para las pruebas de chats y grupos. */
export const TRIO: PublicProfile[] = ['Marta', 'Laia', 'Jordi'].map((displayName, i) => ({
  accountId: `01900000-0000-7000-8000-00000000000${i + 1}`,
  username: displayName.toLowerCase(),
  displayName,
  verified: false,
}));

interface FakeDevice extends RegisterDeviceRequest {
  deviceId: number;
}

/**
 * Servidor de mensajería en memoria para las pruebas de la app: guarda claves públicas y sobres
 * opacos, igual que el real (core/messaging). Cada cuenta tiene un móvil o los que se pidan.
 */
export class FakeMessagingServer {
  /** El próximo envío llega, pero quien lo manda no recibe la respuesta. */
  loseNextSendReply = false;
  /** El servidor rechaza los envíos a esta cuenta (bloqueo, cuenta cerrada). */
  readonly refuses = new Set<string>();
  /** Sin red: el servidor no contesta a quien pregunta por su dispositivo. */
  offline = false;
  now = () => new Date();
  private readonly devices = new Map<string, FakeDevice[]>();
  /** Lo que espera cada móvil (`cuenta:móvil`). */
  private readonly queues = new Map<string, IncomingEnvelope[]>();
  /** Adjuntos tal como los guarda el servidor: solo bytes cifrados. */
  readonly blobs = new Map<string, Uint8Array>();
  /** Archivos del «móvil»: ruta local → contenido en claro. */
  readonly localFiles = new Map<string, Uint8Array>();

  /** Sobres que una cuenta tiene sin recoger. */
  waitingFor = (accountId: string, device = 1) =>
    this.queues.get(`${accountId}:${device}`)?.length ?? 0;

  /** Un servidor malicioso: cambia lo que una cuenta tiene sin recoger. */
  rewrite(accountId: string, change: (envelope: IncomingEnvelope) => IncomingEnvelope) {
    const own = `${accountId}:1`;
    this.queues.set(own, (this.queues.get(own) ?? []).map(change));
  }

  files(): AttachmentFiles {
    return {
      keep: async (uri) => uri,
      locate: (uri) => uri,
      release: async () => undefined,
      adopt: async () => undefined,
      sweep: async () => undefined,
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
      opened: (pointer) => {
        const uri = `file:///cache/adjuntos/${pointer.id}`;
        return this.localFiles.has(uri) ? uri : null;
      },
      remove: async (pointer) => {
        this.localFiles.delete(`file:///cache/adjuntos/${pointer.id}`);
      },
    };
  }

  api(accountId: string, deviceId = 1): MessagingApi {
    const own = `${accountId}:${deviceId}`;
    const queue = () => this.queues.get(own) ?? [];
    const mine = () => this.devices.get(accountId)!.find((d) => d.deviceId === deviceId)!;
    /** A los que puede cifrar: todos menos el que pregunta. */
    const reachable = (target: string) =>
      (this.devices.get(target) ?? []).filter(
        (d) => target !== accountId || d.deviceId !== deviceId,
      );
    return {
      register: async (req) => {
        const others = (this.devices.get(accountId) ?? []).filter((d) => d.deviceId !== deviceId);
        this.devices.set(accountId, [...others, { ...req, deviceId }]);
        return { deviceId };
      },
      uploadKeys: async ({ oneTimeKeys, fallbackKey }) => {
        const d = mine();
        d.oneTimeKeys.push(...oneTimeKeys);
        if (fallbackKey) d.fallbackKey = fallbackKey;
      },
      keyCount: async () => {
        if (this.offline) throw new ApiError('NETWORK', 'Sin conexión');
        return { oneTimeKeys: mine().oneTimeKeys.length };
      },
      devices: async (target) => {
        if (this.offline) throw new ApiError('NETWORK', 'Sin conexión');
        return {
          accountId: target,
          devices: reachable(target).map((d) => ({
            deviceId: d.deviceId,
            identityKey: d.identityKey,
          })),
        };
      },
      bundles: async (target): Promise<AccountBundles> => {
        if (this.offline) throw new ApiError('NETWORK', 'Sin conexión');
        const devices = reachable(target).map((d) => {
          const oneTimeKey = d.oneTimeKeys.shift();
          return {
            deviceId: d.deviceId,
            identityKey: d.identityKey,
            signingKey: d.signingKey,
            fallbackKey: d.fallbackKey,
            ...(oneTimeKey ? { oneTimeKey } : {}),
          };
        });
        return { accountId: target, devices };
      },
      send: async ({ recipientId, envelopes }) => {
        if (this.offline) throw new ApiError('NETWORK', 'Sin conexión');
        if (this.refuses.has(recipientId)) throw new ApiError('NOT_FOUND', 'No existe', 404);
        const serverTimestamp = this.now().toISOString();
        for (const { deviceId: to, type, body } of envelopes) {
          const key = `${recipientId}:${to}`;
          const incoming = {
            id: uuidv7(),
            senderId: accountId,
            senderDeviceId: deviceId,
            type,
            body,
            serverTimestamp,
          };
          this.queues.set(key, [...(this.queues.get(key) ?? []), incoming]);
        }
        if (this.loseNextSendReply) {
          this.loseNextSendReply = false;
          throw new ApiError('NETWORK', 'Sin respuesta');
        }
        return { serverTimestamp };
      },
      inbox: async (after) => {
        if (this.offline) throw new ApiError('NETWORK', 'Sin conexión');
        const left = after ? queue().filter((e) => e.id > after) : queue();
        return { envelopes: left.slice(0, 100), more: left.length > 100 };
      },
      ack: async (ids) => {
        this.queues.set(
          own,
          queue().filter((e) => !ids.includes(e.id)),
        );
      },
    };
  }

  /** Mensajería real (Olm en WebAssembly) de una cuenta contra este servidor. */
  async runtime(
    accountId: string,
    profiles: PublicProfile[],
    {
      sync,
      device,
      ...options
    }: Partial<Pick<RuntimeDeps, 'now' | 'rules' | 'engine' | 'store'>> & {
      sync?: boolean;
      /** Un segundo móvil de la misma cuenta. */
      device?: number;
    } = {},
  ): Promise<MessagingRuntime> {
    const runtime = new MessagingRuntime({
      accountId,
      api: this.api(accountId, device),
      files: this.files(),
      ...options,
      engine: options.engine ?? createNodeOlmEngine(),
      store: options.store ?? new MemoryMessagingStore(),
      profiles: async (ids) => profiles.filter((p) => ids.includes(p.accountId)),
    });
    await runtime.start({ sync });
    return runtime;
  }
}
