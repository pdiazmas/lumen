import { uuidv7 } from '@lumen/crypto';
import type { CallsApi } from '@/calls/api';
import type { CallEngine, CallSession, ConnectOptions } from '@/calls/engine';

interface Member {
  options: ConnectOptions;
  /** Clave con la que este móvil cifra y descifra los medios. */
  key?: string;
}

/**
 * Servidor de medios en memoria: salas con quien está conectado. Como el real, no recibe la
 * clave; cada móvil la guarda en su sesión.
 */
export class FakeCallServer {
  private readonly rooms = new Map<string, Map<string, Member>>();

  api(accountId: string): CallsApi {
    return {
      create: async () => {
        const id = uuidv7();
        this.rooms.set(id, new Map());
        return id;
      },
      join: async (callId) => {
        if (!this.rooms.has(callId)) throw new Error('NOT_FOUND');
        return { url: 'wss://llamadas.test', token: `${callId}:${accountId}` };
      },
    };
  }

  readonly engine: CallEngine = {
    connect: async (options) => {
      const [room, identity] = options.token.split(':') as [string, string];
      const members = this.rooms.get(room)!;
      const member: Member = { options, ...(options.key ? { key: options.key } : {}) };
      members.set(identity, member);
      this.notify(room);
      const session: CallSession = {
        setMicrophone: async () => undefined,
        setCamera: async () => undefined,
        switchCamera: async () => undefined,
        setSpeaker: async () => undefined,
        setKey: async (key) => {
          member.key = key;
        },
        leave: async () => {
          members.delete(identity);
          this.notify(room);
        },
      };
      return session;
    },
    ParticipantVideo: () => null,
  };

  /** Claves de los conectados a una sala: quien no la tiene no puede ver ni oír nada. */
  keys(room: string): Record<string, string | undefined> {
    return Object.fromEntries([...(this.rooms.get(room) ?? [])].map(([id, m]) => [id, m.key]));
  }

  private notify(room: string) {
    const members = this.rooms.get(room)!;
    for (const [identity, { options }] of members) {
      options.onParticipants([...members.keys()].filter((id) => id !== identity));
    }
  }
}
