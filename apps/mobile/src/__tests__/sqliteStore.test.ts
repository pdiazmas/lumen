import { openMessagingStore, wipeMessagingStore } from '@/messaging/sqliteStore';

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
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => mockDb),
  deleteDatabaseAsync: jest.fn(async () => void mockLog.push('DROP')),
}));

describe('Base local cifrada de los chats (MSG-01, SEC-16)', () => {
  test('las transacciones van por la conexión con la clave y una detrás de otra', async () => {
    const store = await openMessagingStore();
    expect(mockLog[0]).toBe('PRAGMA');
    mockLog.length = 0;
    await Promise.all([
      store.applyChanges({ account: 'a', 'session:b.1': null }),
      store.deleteMessages(['m1']),
    ]);
    expect(mockDb.withExclusiveTransactionAsync).not.toHaveBeenCalled();
    expect(mockLog).toEqual(['BEGIN', 'INSERT', 'DELETE', 'COMMIT', 'BEGIN', 'DELETE', 'COMMIT']);
  });

  test('un fichero de otra sesión que no abre con la clave se borra y se crea de nuevo', async () => {
    mockLog.length = 0;
    mockDb.execAsync
      .mockImplementationOnce(async () => void mockLog.push('PRAGMA'))
      .mockImplementationOnce(async () => {
        throw new Error('file is not a database');
      });
    await openMessagingStore();
    expect(mockLog).toEqual([
      'PRAGMA',
      'CLOSE',
      'DROP',
      'PRAGMA',
      'BEGIN',
      'CREATE',
      'PRAGMA',
      'COMMIT',
    ]);
  });

  test('si falla por otra cosa (disco lleno) el fichero no se borra (ROB-21)', async () => {
    mockLog.length = 0;
    mockDb.execAsync
      .mockImplementationOnce(async () => void mockLog.push('PRAGMA'))
      .mockImplementationOnce(async () => {
        throw new Error('database or disk is full');
      });
    await expect(openMessagingStore()).rejects.toThrow('disk is full');
    expect(mockLog).toEqual(['PRAGMA', 'CLOSE']);
  });

  test('al salir se cierra la conexión antes de borrar el fichero', async () => {
    await openMessagingStore();
    mockLog.length = 0;
    await wipeMessagingStore();
    expect(mockLog).toEqual(['CLOSE', 'DROP']);
  });
});
