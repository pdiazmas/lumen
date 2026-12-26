import * as SecureStore from 'expo-secure-store';
import { openMessagingStore, wipeMessagingStore } from '@/messaging/sqliteStore';

const ACCOUNT = '01900000-0000-7000-8000-000000000001';

/** Conexión falsa de expo-sqlite: apunta qué se ejecuta y en qué orden. */
const mockLog: string[] = [];
const mockDb = {
  execAsync: jest.fn(async (sql: string) => void mockLog.push(sql.trim().split(/\s+/)[0]!)),
  runAsync: jest.fn(async (sql: string) => void mockLog.push(sql.split(' ')[0]!)),
  getAllAsync: jest.fn(async () => []),
  getFirstAsync: jest.fn(async () => null),
  withTransactionAsync: jest.fn(async (run: () => Promise<void>) => {
    mockLog.push('BEGIN');
    await run();
    mockLog.push('COMMIT');
  }),
  withExclusiveTransactionAsync: jest.fn(),
  closeAsync: jest.fn(async () => void mockLog.push('CLOSE')),
};
jest.mock('expo-file-system', () => ({
  File: function (
    this: { exists: boolean; name: string; moveSync: unknown },
    _dir: string,
    n: string,
  ) {
    this.name = n;
    this.exists = n === 'lumen-mensajes.db';
    this.moveSync = (target: { name: string }) => void mockLog.push(`MOVE→${target.name}`);
  },
}));
jest.mock('expo-sqlite', () => ({
  defaultDatabaseDirectory: '/datos',
  openDatabaseAsync: jest.fn(async () => mockDb),
  deleteDatabaseAsync: jest.fn(async () => void mockLog.push('DROP')),
}));

describe('Base local cifrada de los chats (MSG-01, SEC-16)', () => {
  test('las transacciones van por la conexión con la clave y una detrás de otra', async () => {
    const opened = await openStore();
    expect(mockLog[0]).toBe('PRAGMA');
    mockLog.length = 0;
    await Promise.all([
      opened.applyChanges({ account: 'a', 'session:b.1': null }),
      opened.deleteMessages(['m1']),
    ]);
    expect(mockDb.withExclusiveTransactionAsync).not.toHaveBeenCalled();
    expect(mockLog).toEqual(['BEGIN', 'INSERT', 'DELETE', 'COMMIT', 'BEGIN', 'DELETE', 'COMMIT']);
  });

  /** Cada prueba cierra lo suyo: si no, la siguiente empieza cerrando la conexión anterior. */
  let store: Awaited<ReturnType<typeof openMessagingStore>> | null = null;
  const openStore = async () => (store = await openMessagingStore(ACCOUNT));
  afterEach(async () => {
    await store?.close();
    store = null;
  });

  const STEP = ['BEGIN', 'CREATE', 'PRAGMA', 'COMMIT'];
  const REOPENED = ['PRAGMA', ...STEP, ...STEP, ...STEP, ...STEP, ...STEP, 'PRAGMA', 'INSERT'];

  const openUnreadable = async () => {
    mockLog.length = 0;
    mockDb.execAsync
      .mockImplementationOnce(async () => void mockLog.push('PRAGMA'))
      .mockImplementationOnce(async () => {
        throw new Error('file is not a database');
      });
    await openStore();
  };

  test('con la clave de siempre, un fichero que no abre está dañado: se aparta, no se borra (ROB-38)', async () => {
    await (await openStore()).close();
    await openUnreadable();
    expect(mockLog).toEqual(['PRAGMA', 'CLOSE', 'MOVE→lumen-mensajes.danada.db', ...REOPENED]);
  });

  test('un fichero de otra sesión que no abre con la clave se borra y se crea de nuevo', async () => {
    // Sin clave en el llavero se crea una nueva: el fichero que hubiera es de una sesión anterior.
    await SecureStore.deleteItemAsync('lumen.messaging.dbkey');
    await openUnreadable();
    expect(mockLog).toEqual(['PRAGMA', 'CLOSE', 'DROP', ...REOPENED]);
  });

  test('si falla por otra cosa (disco lleno) el fichero no se borra (ROB-21)', async () => {
    mockLog.length = 0;
    mockDb.execAsync
      .mockImplementationOnce(async () => void mockLog.push('PRAGMA'))
      .mockImplementationOnce(async () => {
        throw new Error('database or disk is full');
      });
    await expect(openMessagingStore(ACCOUNT)).rejects.toThrow('disk is full');
    expect(mockLog).toEqual(['PRAGMA', 'CLOSE']);
  });

  test('al salir se cierra la conexión antes de borrar el fichero, y la clave se va del llavero', async () => {
    await openStore();
    mockLog.length = 0;
    expect(await SecureStore.getItemAsync('lumen.messaging.dbkey')).not.toBeNull();
    await wipeMessagingStore();
    expect(mockLog).toEqual(['CLOSE', 'DROP']);
    expect(await SecureStore.getItemAsync('lumen.messaging.dbkey')).toBeNull();
  });
});
