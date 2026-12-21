import { openMessagingStore } from '@/messaging/sqliteStore';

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
};
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn(async () => mockDb) }));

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
});
