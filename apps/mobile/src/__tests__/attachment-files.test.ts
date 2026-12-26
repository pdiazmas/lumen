const mockDisk = new Map<string, number>();
jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) =>
    parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class File {
    readonly uri: string;
    readonly extension = '.jpg';
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    get size() {
      return mockDisk.get(this.uri) ?? 0;
    }
    async copy(target: File) {
      mockDisk.set(target.uri, this.size);
    }
    delete() {
      mockDisk.delete(this.uri);
    }
  }
  class Directory {
    readonly uri: string;
    readonly exists = true;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
  }
  const Paths = {
    cache: { uri: 'file:///cache' },
    document: { uri: 'file:///doc' },
    basename: (uri: string) => uri.split('/').pop(),
  };
  return { File, Directory, Paths, FileMode: {}, UploadType: {} };
});
import { initCrypto } from '@lumen/crypto';
import { nativeAttachmentFiles as files } from '@/messaging/attachments';

const PHOTO = { id: 'a1', key: 'k', size: 3, type: 'image', mime: 'image/jpeg' } as const;

beforeAll(() => initCrypto());

test('reenviar una foto no borra la del mensaje original (R3A-03)', async () => {
  const opened = 'file:///cache/adjuntos/a1/LUMEN foto.jpg';
  mockDisk.set(opened, 3);
  const kept = await files.keep(opened);
  expect(mockDisk.get(kept)).toBe(3);
  expect(files.opened(PHOTO)).toBe(opened);
});

test('lo que deja la cámara sí se borra al copiarlo (PRI2-11)', async () => {
  const taken = 'file:///cache/ImagePicker/foto.jpg';
  mockDisk.set(taken, 3);
  await files.keep(taken);
  expect(mockDisk.has(taken)).toBe(false);
});
